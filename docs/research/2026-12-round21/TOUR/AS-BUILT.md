# R21-TOUR as built

## Part 1: the engine, the preference keys and the switch

Package TOUR of Round 21, part 1 of `TOUR/SPEC.md` (sections 4.1, 5, 12.1, 12.2 and 14) with the
sign-off rulings S17 and S19, built on the wave 1 tree `e5109aaf` on branch `r21/tour` in three
commits: the engine with its keys, switch, tests and docs; two fixes found in the screenshot pass;
and this record. No tour content and no anchors (part 2). No gate in the entry: the part 1 build
adds 0 bytes to the entry chunk. `engine/case_manager.py`, `engine/risk.py` and
`engine/signatures.py` are untouched; no model call, no log or source read, no new KV namespace,
index, table, route or dependency.

### What shipped

#### Backend: three personal preference keys (5.1, TOUR-D18, D4, D5)

* `backend/app/models.py`: `TOURS_SEEN_PREF_KEY` (`tours_seen`), `TOURS_OFFER_PREF_KEY`
  (`tours_offer`) and `TOURS_AUTO_PREF_KEY` (`tours_auto`), the patterns
  `^[a-z][a-z-]{1,23}\.[1-9][0-9]{0,2}$` (a finished tour, `<tour>.<version>`) and
  `^[a-z][a-z-]{1,23}:[1-3]$` (the offer, `<tour>:<times left>`), `MAX_TOURS_SEEN` 30 and
  `TOUR_OFFER_NEW_ACCOUNT` (`console:3`). Normalised on load in the existing `UserPrefs.misc`
  normaliser: invalid entries of `tours_seen` are dropped, a repeated entry keeps its last
  position, the newest 30 stay; an invalid offer or switch is removed, never coerced. Properties
  `tours_seen`, `tours_offer` and `tours_auto` (absent reads as on).
* `backend/app/api/routes_prefs.py`: `tours_seen` joins `_AUDITED_MISC_KEYS`, so finishing a tour
  is one audited personal preference change (written before the save; `503` when the audit log
  cannot be written, as for the Round 14 keys). The offer and the switch are not audited. The body
  of `_prefs_user_id` is now the public `prefs_bucket_id(request, state)`; the old name stays as
  an alias.
* `backend/app/whats_new.py`: `stamp_new_account` writes `tours_offer: console:3` beside
  `whats_new_seen` in one patch, on every account create path (`POST /api/users`, the single
  sign-on create branch, `POST /api/setup/account`), and still stamps the offer when the release
  notes file is missing. New `stamp_tour_offer(state, bucket)`, best effort.
* `backend/app/api/routes.py`: `setup_complete` stamps the offer on the caller's bucket once, on
  the first completion only (`not _before.setup_complete`), after the audited settings write; a
  failed stamp never fails the completion. Existing accounts are never stamped.
* Tests: `backend/tests/test_round21_tour_prefs.py` (19 cases: normalisation, the audit and its
  `503`, the real audit log with Demo on and off, every stamp path, the first completion with
  sign-in on and off, a failed stamp, existing accounts after a restart, the keys only in the
  `user_prefs` KV document, user delete and factory reset clearing them, and the catalogue parity
  test against `webui/src/soc/tours/catalog.json`); `test_round16_whats_new.py` has one case
  renamed and extended (a new account gets both keys; without the notes file, the offer only).

#### Console: the engine (`webui/src/soc/tours/**`, lazy)

* `onboarding.ts` (TOUR-D16): `pageOpenable`, `opensRecord` and `HasPermission` moved from
  `whats-new/notes.ts` (which re-exports them), `anotherDialogOpen` (now also counting
  `[data-tour-step]`), `WHATS_NEW_OPEN_DELAY_MS` (1,500 ms), the per-tab flag
  (`soc.onboarding.pushed:<user>` in `sessionStorage`) and the What's new outcome
  (`settleWhatsNew`, `whatsNewSettled`). `WhatsNewHost` settles `nothing` when its plan is `null`
  and `opened` plus the tab flag when the automatic welcome opens (never on a `force` re-open).
* `whats-new/WhatsNewGate.tsx`: the request store (`TourRequest`, `getTourRequest`,
  `subscribeTour`, `setTourRequest`) and `loadTourHost`, beside the unchanged `WhatsNewGate`.
  Nothing in the entry graph reads them yet, so the build tree-shakes them.
* `catalog.json` and `catalog.ts`: the seven tours of SPEC 5.3 (id, version, title, summary,
  minutes, page, view, required grant, next tour), `tourAvailable` and `onListView`.
* `types.ts`, `plan.ts` (the pure planner, copy precedence demo, noGrant, grant, phone, default,
  and the fallback copy at resolution), `runner.ts` (the pure reducer of the SPEC 5.5 table and
  `progressOf`), `place.ts` (card placement with a 12 px gap and a 16 px margin, the visible part
  and the spotlight box), `anchors.ts` (alias table, `[data-tour]` selectors, visibility, the
  four second resolver with fallbacks from 300 ms, reveal under the top bar), `layers.ts`
  (`modalDialogOpen`), `storage.ts` (progress in `sessionStorage`, the seen mirror in
  `localStorage`), `marker.ts` (read before write merge of `tours_seen` with the local mirror),
  `copy.ts`, `entry.ts` (`requestTour`, `startTour` with an error toast when the chunk cannot load,
  `tourStateOf`, `useTourState`), `attr.ts`.
* `TourHost.tsx` (default export): plans and walks a tour; the view rule through the router (an
  unsaved changes guard still asks; a navigation not made within 1 s ends the tour as blocked with
  a toast); the anchor wait and reveal; the step hides while a modal dialog is open (polled every
  500 ms) and resumes without moving focus; leaving the tour's view pauses it with a toast; Case
  opened advances the triage step; on the end it writes the marker, chains the next tour when asked
  and returns focus to the invoker, then to the focus holder, then to the main region. Focus moves
  to the step heading on a start, Next and Back, once the card is placed. With no request it
  decides the one time offer (TOUR-D3): the stamp, the switch, the tour available with a
  definition, What's new settled as nothing or given up after 10 s, not pushed in this tab, not on
  Chat, no record open, no modal, 1,500 ms after mount; it decrements the stamp (clears it on the
  last showing) and marks the tab.
* `TourCard.tsx` (desktop) and `TourSheet.tsx` (phones, `(max-width: 767.98px), (max-height:
  479.98px)`): a portalled `div` with `role="dialog"`, labelled and described, never `aria-modal`
  or `data-state`, `data-tour-step`, `z-[42]`; Escape ends, the arrows move, on the step only;
  Back, Next or Done, Next tour, the close button; while the next step is pending the buttons are
  `aria-disabled` and, after 200 ms, a static "Opening {page}…" line with `aria-busy` (L1 to L12).
* `Spotlight.tsx`: the ring (`z-[41]`) with a light dim on desktop and the ring alone on phones
  and in forced colours.
* `OfferToast.tsx`: one Sonner toast (`tour-offer`, no timeout) with **Take the tour**, **Not now**
  and **Don’t show again** in that order; Don’t show again writes `tours_auto: false` and clears
  the offer in one patch.
* `TourStart.tsx`: the start control in four forms (help tip footer, menu item, link, button),
  showing Resume when the tour is in progress.
* `defs/index.ts`: `TOUR_DEFS`, empty. `ALIASES` in `anchors.ts`, empty.

#### Console: the switch and the rest

* `components/CustomizationSection.tsx`: **Offer guided tours** in Settings, Appearance, after the
  What's new switch (`id="tours-auto"`), with the help text of SPEC 5.9. Off writes
  `{tours_auto: false, tours_offer: null}` in one patch; on writes `{tours_auto: true}`.
* `pages/settings/settings-sections-meta.ts`: the search words (tour, tours, guided tour,
  onboarding) and one `SETTING_ANCHORS` row.
* `lib/types.ts`: `TourPrefsMisc`. `__tests__/uix-files.ts`: `soc/tours/` and
  `soc/onboarding.ts`, so the spelling and relative time guards read them.
* Docs: `docs/reference/configuration.md` (three rows and the audit and stamp paragraph) and
  `docs/administration/settings.md` (the switch). Regenerated: the console map and the app
  knowledge corpus (1,530 chunks).

### Deviations from the SPEC

* **The store is written as arrow constants** (`getTourRequest`, `subscribeTour`,
  `setTourRequest`), not function declarations: 41 B less in the folded gate measurement
  (310,631 B against 310,590 B). The interface and behaviour are those of SPEC 5.4.
* **The host and `useTourState` subscribe to the store too** (SPEC 5.4: only the gate subscribes,
  the host reads during render). The host then sees a request whether or not the gate re-renders
  it (part 1 has no gate, and the tests render the host alone), and a start control shows Resume
  as soon as a run starts. Both are in lazy chunks, so no entry bytes.
* **A tour that starts dismisses a pending offer toast** (the stamp is left as it was). The SPEC
  is silent; the screenshot pass showed the toast staying beside a running tour.
* **The phone sheet's close button** is a 44 px target in the sheet's top right corner, with the
  progress line padded beside it and the heading full width (the desktop card keeps its 32 px
  button). The first layout let the larger button overlap the heading.
* **A request is new when it is a different object.** `entry.ts` gives each request a sequence
  number above the one in force (`nextTourSeq`), so the same tour asked again restarts it.
* **Removing an optional last step while going forward ends the tour as done.** The SPEC table
  covers an empty plan (closed) and a removal before the last step; a run whose last step is
  optional and not on screen has shown every other step, so it ends as finished.
* **One record.** SPEC 14 names a `HANDOFF-part2.md`; the hand-off to part 2 is the section below
  instead, so the round's records stay in one file per package.

### Measurements

#### Entry chunk (stamped as CI builds it: `TLSOC_VERSION=0.2.2`, `TLSOC_RELEASE_CHANNEL=testing`, a 40 character SHA, an ISO date; `npm run build`)

| Tree | Entry | Delta |
|---|---|---|
| Wave 1 (`e5109aaf`) | 310,091 B | |
| Part 1 as committed | 310,091 B | **0 B** |

`bundle-first-paint.test.ts` with `REQUIRE_DIST_BUILD=1`: 36 of 36 on that build.

Scratch wiring for part 2 (not committed; `vite build`, stamped, same base):

| Gate variant | Entry | Delta |
|---|---|---|
| SPEC 5.4 folded `OnboardingGate`, two boundaries, store as function declarations | 310,631 B | +540 B |
| Same, store as arrow constants (as committed) | 310,590 B | +499 B |
| Folded gate with a `useReducer` counter for the store (the TOUR-D6 fallback) | 310,575 B | +484 B |
| One lazy hosts module rendering both hosts, `loadTourHost` still exported by the gate | 310,557 B | +466 B |
| One lazy hosts module rendering both hosts, each in its own boundary, `loadTourHost` moved out of the gate module | 310,442 B | +351 B |

The SPEC's +337 B prototype does not hold on this tree: with a real host chunk the entry also
carries the dynamic import's preload list (the host chunk and the shared `onboarding` chunk names,
about 64 B), the loader and the lazy wrapper, the store exports the lazy chunks import from the
entry (about 32 B) and the second Suspense boundary. The best measured variant is 1 B over the
350 B allowance; see the hand-off.

#### Lazy chunks (scratch wiring, no definitions)

The host chunk (`TourHost`, the engine without the seven tours) is 26,571 B raw against the
34,000 B ceiling of SPEC 11; the shared `onboarding` chunk is 897 B. With no entry point yet,
`entry.ts` lands in the host chunk; part 2's start controls split it out.

#### Tests and gates

* Backend: `test_round21_tour_prefs.py` 19 passed; with every file that pins what changed
  (`test_round16_whats_new.py`, `test_user_prefs.py`, `test_round19_appearance_prefs.py`,
  `test_audit_record_fields.py`, `test_route_auth_coverage.py`, `test_app_knowledge.py`) 501
  passed, proxy and AWS variables unset. Earlier in the build the Round 16 What's new, WP01,
  FXE, WP18B, Round 14 contract and shipped content tests passed as well. Ruff (the CI fatal set)
  clean on the changed files; the full suite is left to the merge step.
* Console Vitest: the 13 tour files 125 passed (`plan` 8, `runner` 14, `place` 7, `anchors` 14,
  `layers` 3, `store` 3, `catalog.contract` 7, `marker` 5, `tour-host` 27, `tour-offer` 21,
  `tour-card` 7, `tour-keys` 2, `entry` 7), `host.pushed` 3, `customization.tours` 3; with the
  What's new suite 196 passed in 21 files, zero stderr. The console grammar, copy spelling,
  relative time, loading language and popover name guards passed (116); a 71 file run of every
  suite pinning the moved helpers, the settings metadata and the console map passed.
* `tsc --noEmit` clean; eslint clean on the changed files; `npm run gates` passed;
  `check:types` without drift; `docs:check`, `check_docs.py` (102 pages), `check_version.py`,
  `build_release_notes.py --check`, `build_app_knowledge.py --check` (1,530 chunks) and
  `check_ci_contract.py` passed.
* Dash check on the lines added since `e5109aaf`: 0. Spine check against `92ace0fe`: empty.

### Screenshots

Taken on a seeded Demo started from this worktree, light and dark, 1440 and 390 px wide,
`deviceScaleFactor` 2, kept in the builder's scratch area (not in the repository), 26 files:

* `TOUR-p1-switch-{light,dark}-{1440,390}.png`: Settings, Appearance, **Offer guided tours**
  (committed code).
* `TOUR-p1-offer-{light,dark}-{1440,390}.png`: the offer toast on the Cyber Defence Center, on
  the scratch gate of part 2 with a stamped account.
* `TOUR-p1-engine-{light,dark}-1440-step{1..5}.png` and `TOUR-p1-engine-{light,dark}-390-step{1..4}.png`:
  the card, the ring and the phone sheet walking a scratch fixture tour ("Engine check" steps over
  the navigation panel, search, the page title and a centred step; on phones the navigation step
  is dropped). These show the engine only, not the part 2 tours, and are not for the release
  notes.

Checked in the same run: the ring is on top of its anchor on every ringed step
(`elementFromPoint`), the step heading holds focus on every step, Done writes
`tours_seen: ["console.1"]`, the offer shows once per new tab and moves the stamp from
`console:3` to `console:2`, and the seeded install's setup completion stamped the offer.

### Hand-off

#### To TOUR part 2

* **The entry allowance.** The SPEC 5.4 gate measures +499 B here (+484 B with the counter
  fallback), over the 350 B allowance. The one variant near it: a small lazy hosts module (for
  example `whats-new/onboarding-hosts.tsx`) that renders `WhatsNewHost` and `TourHost`, each lazy
  in its own Suspense boundary, loaded by a gate with one boundary when What's new is wanted, a
  request is in force or an offer is stamped; `loadTourHost` then lives outside the gate module
  (`entry.ts` imports it from there). Measured +351 B; with the counter fallback as well it should
  land near +336 B (not measured). What's new then waits one more chunk, inside its 1,500 ms open
  delay. Measure on the integrated tree, stamped, per file through the source map, and record the
  figure here; the orchestrator's ruling decides if nothing fits.
* **Definitions and aliases.** `TOUR_DEFS` and `ALIASES` are empty; the offer needs a definition
  (`TOUR_DEFS[id]`) before it shows, so nothing is offered until part 2 lands. Accounts created
  between the two parts keep their stamp and see the offer after part 2.
* **The triage anchor.** The host opens the first case from `cm.queue-row` by reading the row's
  `data-case-id` (validated with `isSafeCaseId`); the anchor element must carry it.
* **Entry points.** `TourStart` (help tip footer, menu item, link, button), `startTour`,
  `tourStateOf` and `useTourState` are ready for the Help Center panel, the palette group, page
  help, Case Manager, the Chat prompt library and What's new.
* **Docs left for part 2:** `reference/api.md` (the audited list names `misc.whats_new_seen` and
  `misc.tours_seen`), `getting-started/tours.md`, the `mkdocs.yml` entry, `USAGE.md`,
  `ui-standard.md`, `design-system.md`, and the `tour` field of the release notes generator.
* **Generated files.** The console map and the knowledge corpus are regenerated after each merge,
  never hand merged.

#### To REC

* **CHANGELOG** `[Unreleased]`, after part 2: the SPEC 13 line ("Guided tours: seven short tours of
  the Console, started from the Help Center, search, page help, Case Manager, the Chat prompt
  library or What's new; one offer to new accounts") and the contracts: three `misc` keys
  (`tours_seen`, audited; `tours_offer`; `tours_auto`), the offer stamped on every new account and
  on the first setup completion, the `tour` field of release notes and the `OnboardingGate`
  rename. Part 1 alone adds the keys, the stamps and the **Offer guided tours** switch.
* **What's new** 0.2.2: the SPEC 13 highlight (id `guided-tours`, kind `new`, area `help`, title
  **Guided tours**, its summary, `tour: "console"`, `help: "getting-started/tours/"`), with the
  triage tour's **Your queue** step in light and dark from part 2's measurement run. The part 1
  engine shots use a fixture tour and are not for the notes; the switch shots can illustrate
  the Help Center page.
* **Help Center:** part 1 wrote the configuration rows and the settings paragraph; the rest is
  part 2's (above).
* **Known limitations:** the SPEC 13 list, plus: existing accounts are not offered a tour; the
  offer shows in each new browser tab until its three showings are used.
* **ROADMAP:** the SPEC 13 items (tour deep links and links from the installed Help Center, a
  checklist for administrators, hotspots for new features, Settings and Analytics tours, a key
  guide step on a source's Configuration tab).
* **AGENTS.md:** layout lines for `webui/src/soc/tours/**` and `webui/src/soc/onboarding.ts`, the
  three `misc` keys and the stamps in the models line, `prefs_bucket_id` in the routes line, and
  `WhatsNewGate` becoming `OnboardingGate` once part 2 lands.

## Review

Two independent reviews of `6b112d1d` (contract, correctness and the non-negotiables; experience,
copy, accessibility, loading and grammar on a seeded Demo with scratch wiring). Each finding was
verified here, by reading the code and with a test that fails on `6b112d1d` where a test can hold
it. The fixes are commits `c9711717` (backend and docs), `5cfe3911` (host and runner) and
`d9ed56c3` (offer toast, step, sheet and switch).

### Verdicts

| Id | Verdict | Resolution |
|---|---|---|
| TOUR1-R1 | Confirmed | Measured here: 20,000 distinct items took 2.5 s and 100,000 took about 60 s. `_normalise_tours_seen` now walks the list from its end with a set and stops at the newest 30, the same result in linear time; `test_a_long_seen_list_is_normalised_in_linear_time` sends 100,000 items with a repeat and holds the order and a 0.5 s bound (it failed at 59.7 s before the fix). |
| TOUR1-R2 | Confirmed | A request that cannot start (unknown, unavailable, or no steps for the viewer) now ends a running tour through the reducer (`CLOSE`), so focus returns, progress is cleared and nothing is left polling; test "ends a running tour cleanly when a request with no steps arrives". |
| TOUR1-R3 | Confirmed | The focus holder is taken when the first step opens (the showing effect, once a run), not when the request arrives, as TOUR-D20 says; a holder inside a step is ignored. Test "returns focus to what held it when the first step opened". |
| TOUR1-R4 | Confirmed | The offer toast closes itself on a `hashchange` to Chat and, checked every second, once `#socMain` is gone; without the shell its buttons only close it (no preference write, no request). The host's deferred unmount also dismisses the toast when the shell is gone, and keeps it when only the host unmounts. Three tests in `tour-offer.test.tsx`; in the browser the toast was gone after a move to Chat. |
| TOUR1-R5 | Confirmed | A pause writes the paused tour's step whenever the stored progress belongs to another tour or version (the last shown step of the same tour is kept). Test "records the paused tour's step over another tour's progress". |
| TOUR1-R6 | Confirmed | The two `configuration.md` rows name their formats in words with an example (`console.1`, `console:3`); the knowledge corpus is regenerated (1,530 chunks) and reads them whole. The older `builtin:<name>` row has the same stripping and predates TOUR; left as it is. |
| TOUR1-R7 | Confirmed | New tests kill the surviving mutations: Next tour chains with the marker and the same invoker (M20), no offer without a definition (M27) or for an unavailable tour (M39), the sheet layout's ring has no dim (M35), plus R2 (M29) and R5 (M28). The race is fixed: the preparing effect clears a pending navigation that has already landed, so moving away within the first 100 ms pauses instead of blocking; test "pauses, not blocks". |
| TX-1 | Confirmed | A step with no anchor and no fallback is centred by design: the runner shows it with `missing: false` and never removes it as optional (a null anchor with a fallback still reads as missing). Runner and host tests; in the browser the welcome step showed at once, focused, without the missing line. |
| TX-2 | Confirmed | The opening line names a page only while a page or a case the tour opened is on its way (`Run.opening`, set by the view rule and the triage case opening, cleared when the next step resolves). A wait on the person's page keeps the buttons inert and shows no line. A step shown as missing looks once more after a modal closes without the four second wait. The pinned host test now covers the same page wait; new tests cover the case opening line and the dialog resume. |
| TX-3 | Confirmed | While a step shows, the host reads the target's box once a frame and re-places the ring and card only when it changed. Test "moves the ring when its anchor moves without resizing"; in the browser, folding the navigation with Ctrl+B moved the ring to the 64 px rail. |
| TX-4 | Confirmed | `showOfferToast` passes `!border-0 !bg-transparent !p-0 !shadow-none` for the toaster's own box, and the card keeps the surface's 10 px `rounded-lg` (no `rounded-xl`) and fills the toast on a phone. In the browser: the toast's box has no background, border or radius, and the card is the one 10 px frame at 1440 and 390, light and dark. |
| TX-5 | Confirmed | The step's Back, Next, Done and Next tour carry the house busy style (`aria-disabled:cursor-not-allowed aria-disabled:opacity-50`, exported as `BUSY_INERT` from `TourCard.tsx`); test in `tour-card.test.tsx`. |
| TX-6 | Confirmed | The `tours-auto` section has `scroll-mt-24`; in the browser at 390 px its top lands at 96 px, below the 56 px bar. Assertion in `customization.tours.test.tsx`. |
| TX-7 | Confirmed | The sheet's content is `mx-auto w-full max-w-xl`; at 1280 by 450 the sheet is full width and its content 576 px, centred. Assertion in `tour-card.test.tsx`. |
| TX-8 | Confirmed, no change | SPEC 5.6 says a first step shows nothing until it resolves; left for a ruling. With TX-1 a centred first step (the Console welcome) shows at once; part 2's anchor audit should make every first step resolve at once. |
| TX-9 | Confirmed, no change | The switch help and the pause toast are SPEC 5.9 and 6.10 copy, which is final, and promise the Help Center panel and the search group of part 2. In part 1 nothing can start a tour, so the pause toast cannot show; the switch help is visible. Left for a ruling, and for part 2: the gate must not merge without the Help Center panel and the palette group. |
| TX-10 | Confirmed, no change | The palette lists a section before its anchors by design (`allJumpTargets`), and SPEC 5.9 gives the section the tour keywords; dropping them deviates from the SPEC. Left for a ruling. |
| TX-11 | Confirmed, no change | Don't show again writes the switch off without a confirmation; a confirmation toast needs new copy (SPEC 6.10 is final). Left for a ruling. |
| TX-12 | Confirmed | The step heading takes `rounded-sm` with a 2 px offset ring on the popover colour; test in `tour-card.test.tsx`. |
| TX-13 | Confirmed, no change | The ring grows 4 px as SPEC 5.6.2 says; on a phone it touches the page title in the top bar. Cosmetic; left as specified. |
| TX-14 | Confirmed, before TOUR | The forced colours Switch thumb and primary Button edge are shared primitives; handed to UIG1 or UIG2 (the reviewer's fix: `forced-colors:bg-[ButtonText]` on the thumb, `forced-colors:data-[state=checked]:bg-[Highlight]` on the track, `forced-colors:border forced-colors:border-[ButtonText]` on the Button base). |

### Deviations added by the fixes

* **The opening line (TOUR-D10).** It shows only while a page or a case the tour opened is on its
  way; a wait for an anchor on the person's page shows no line, and the inert buttons carry the
  wait. "Opening Logs…" on Logs was not true.
* **A centred step by design.** The runner gains a row: RESOLVED none on a step with no anchor and
  no fallback shows it centred with no missing line, optional or not.
* **Resume of a missing step.** After a modal dialog closes, a step already shown as missing looks
  once more without the four second wait (SPEC 5.5 restarts the wait on every resume).
* **A refused request ends the running tour.** SPEC 5.6 says the request is cleared and nothing
  shows; the running tour now ends as closed instead of being dropped.

### Measurements and gates after the fixes

* Stamped `npm run build` (`TLSOC_VERSION=0.2.2`, `testing`, the 40 character id of `d9ed56c3`,
  an ISO date): entry chunk **310,091 B**, 0 B added, as before. `bundle-first-paint` with
  `REQUIRE_DIST_BUILD=1`: 36 of 36. The built CSS holds every new class.
* Host modules: the five changed files minify from 17,387 B to 19,020 B (+1,633 B, esbuild, one
  module at a time), so the host chunk measured at 26,571 B in part 1 lands near 28,200 B, under
  the 34,000 B ceiling. Part 2 measures it on the integrated tree.
* Backend: `test_round21_tour_prefs.py` (20), with `test_round16_whats_new`, `test_user_prefs`,
  `test_round19_appearance_prefs`, `test_audit_record_fields`, `test_app_knowledge` and
  `test_route_auth_coverage`: 502 passed, proxy and AWS variables unset. Ruff (the CI fatal set)
  clean on the changed files.
* Console: the 13 tour files 144 passed (`tour-offer` 27, `tour-host` 37, `runner` 15,
  `tour-card` 9, the others unchanged), `customization.tours` 3; with the What's new suite and the
  five `CustomizationSection` suites 237 passed in 26 files, zero stderr. The console grammar,
  copy spelling, loading language, popover name and relative time guards pass. `tsc --noEmit`
  and eslint on the changed files clean; `npm run gates` passed; `check:types` without drift.
* Docs: `check_docs.py` (102 pages), `docs:check`, `build_app_knowledge.py --check` (1,530
  chunks) and `check_version.py` pass.
* No added line or commit message since `e5109aaf` carries an em or en dash; the spine diff
  against `92ace0fe` is empty.

### Browser check

On a seeded Demo started from this worktree and a scratch copy of the Console outside the
repository with temporary wiring (the host mounted beside the What's new gate, a four step
fixture tour with two centred steps, and two shell aliases), light and dark, 1440 and 390,
`deviceScaleFactor` 2, plus 1280 by 450: the offer toast is one 10 px frame; Take the tour
dismisses it and the centred welcome step shows at once with focus on its heading and no
missing line; the navigation step's ring follows the fold to the rail; the sheet's content stays
576 px wide on the short window; the Settings anchor lands below the top bar on a phone; the
offer goes on a move to Chat. The screenshots stay in the fixer's scratch area; they show
fixture copy and are not for the release notes. The Demo, the scratch server and the temporary
`backend/.venv` link were stopped and removed; the ignored link the contract review saw is gone.

### Left for the orchestrator

* The rulings above: TX-8 (a first step that waits shows nothing), TX-9 (the switch help and the
  pause toast name part 2 entry points), TX-10 (the section keywords) and TX-11 (no confirmation
  for Don't show again).
* The entry allowance for part 2 is unchanged by the fixes: the best measured gate is +351 B
  against 350 B (hand-off above).
* TX-14 for UIG1 or UIG2.

## Part 2: the seven tours, their anchors and the entry points

Package TOUR of Round 21, part 2 of `TOUR/SPEC.md` (sections 4.2, 5.4, 5.7, 5.8, 6, 9, 11, 12.3
to 12.6, 13 and 14) with the sign-off rulings S17, S19, W10 to W13 and W15 and the WAVE2 section 6
notes, built on the wave 2 tree `5dc9b92e` on branch `r21/tour`. `engine/case_manager.py`,
`engine/risk.py` and `engine/signatures.py` are untouched; no model call, no log or source read,
no new route, KV namespace, index, table or dependency. The one backend change is the release
notes generator's `tour` field.

### What shipped

#### The gate (SPEC 5.4, TOUR-D6, W15)

* **`OnboardingGate`** in `whats-new/WhatsNewGate.tsx` replaces `WhatsNewGate`; `App.tsx` mounts it.
  It holds a sticky wake flag (`wakeTourHost`) and one lazy import of `whats-new/OnboardingHosts.tsx`,
  rendered when What's new is due (the old condition), a tour offer is stamped, or a tour was asked
  for. `WHATS_NEW_LATEST` and `loadWhatsNew` stay where they were.
* **`OnboardingHosts.tsx`** (lazy) holds the request store (`TourRequest`, `getTourRequest`,
  `subscribeTour`, `setTourRequest`, which wakes the gate) and renders the What's new host and the
  tour host, each lazy in its own Suspense boundary, so one that suspends never hides the other.
* **The start module and the hosts build as one chunk.** The tour host loader (`loadTourHost`)
  lives in `tours/entry.ts` and the hosts module imports it from there, so `entry.ts`, the hosts,
  the onboarding helpers, the catalogue, the engine copy and the tour storage are one lazy chunk
  (`entry-*.js`, 7,406 B). Every entry point and the gate then name one chunk on first paint, not
  three. The case page writes the step attribute out (`'data-tour-step'`, held equal to
  `TOUR_STEP_ATTR` by `CaseDetail.tour-keys.test.tsx`), so the case chunks, and Overview, which holds
  a case, never load a tour chunk.

#### The seven tours (SPEC 6, rewritten against the integrated tree)

| Tour | Steps (desktop) | First step (W10) |
|---|---|---|
| Get to know the Console | welcome (centred), navigation, Case Manager row, search, Demo chip (Demo only), Help Center row | centred |
| Triage a case | queue scopes, open a case (`opensCase`), what the agent found, views of one case, act, facts and questions | `cm.scopes` (the band row, drawn on first render) |
| Ask the assistant | composer, scope, suggestions, ready-made questions, history | `chat.composer` |
| Search logs | query bar, source strip, chart, fields, one record | `logs.query-bar` |
| Connect and test a source | figures (fallback: first-run panel), list, a source's page, its last test (desktop only), add a source (optional) | `src.figures` or `src.first-run` |
| Work with runbooks | figures, trials, library, gaps, runs on cases | `rb.figures` (the KPI strip) |
| Hunts and the daily review | state (outside Demo) or the Demo notice (in Demo), tabs, days (desktop), what a report found, work a lead | `page.title` outside Demo, `hunt.demo-note` in Demo |

Shell aliases (`tours/anchors.ts`): `shell.nav` (the `nav-clip` panel of
`aside[aria-label="Primary navigation"]`; the Open navigation button on a phone),
`shell.case-manager` and `shell.help` (the `nav-${item.id}` rows, desktop only), `shell.search`
(the top bar search field, else Open search), `shell.demo` (the Demo chip) and `page.title` (the
routed page header's title row, for a first step whose page waits for its data).

#### Anchors (S19: set only where a step names one)

| Anchor | File |
|---|---|
| `cm.scopes`, `cm.queue-row`, `cm.queue-empty` | `pages/CaseManager.tsx` |
| `cm.meta` | `pages/casedetail/CaseHeaderMeta.tsx` |
| `cm.tabs`, `cm.take-action`, `cm.facts` | `pages/CaseDetail.tsx` |
| `chat.composer` | `chat/composer/Composer.tsx` |
| `chat.scope` | `chat/composer/ScopeControls.tsx` |
| `chat.starters` | `chat/workspace/StartLayout.tsx` (the list) |
| `chat.categories` | `chat/starters/CategoryPills.tsx` |
| `chat.history` | `chat/workspace/HistoryRail.tsx`, `chat/workspace/ThreadToolbar.tsx` |
| `logs.query-bar`, `logs.sources`, `logs.chart` | `components/logs/explorer/QueryBar.tsx`, `SourceStrip.tsx`, `VolumeChart.tsx` |
| `logs.fields` | `components/logs/explorer/LogsExplorer.tsx` (the Fields panel) |
| `logs.event-row` | `components/logs/EventTable.tsx`, `EventPhoneList.tsx` |
| `src.figures`, `src.first-run`, `src.list`, `src.source-link`, `src.last-test`, `src.add`, `src.browse`, `src.demo-note` | `pages/Sources.tsx` |
| `rb.figures`, `rb.library`, `rb.gaps`, `rb.runs` | `pages/Runbooks.tsx` |
| `rb.trials` | `runbooks/library/TrialsPanel.tsx` |
| `hunt.tabs`, `hunt.demo-note` | `hunts/HuntsPage.tsx` |
| `hunt.days` | `hunts/ReportsTab.tsx` |
| `hunt.summary` | `hunts/ReportView.tsx` |
| `hunt.lead-actions` | `hunts/LeadActions.tsx` |

`KpiStrip` and `DemoNotice` pass a `data-tour` prop to their root (neither is in the entry). The
key condition of TOUR-D25 is in `CaseDetail.tsx`: Alt with a digit and `]` typed in a step act on
the case; any other key typed in a step belongs to the step.

#### Entry points (SPEC 5.8, W11, W12)

* **Help Center:** `tours/ToursPanel.tsx`, the **Guided tours** panel above Find guidance: one row
  per tour the viewer can take, its summary, length and state word, and one outline button (Take
  the tour, Take it again or Resume); the panel link **Tour offers in Settings** goes to the
  switch (W13).
* **Search:** the palette's **Guided tours** group, after Actions, only for a typed query, matched
  by the tour words (`tour`, `guided`, `walkthrough` and the rest) and each tour's keywords (W12).
* **Page help:** `PageHeader` takes `helpFooter`, passed to the help tip; Logs, Sources, Runbooks
  and Hunts end their help with **Take the tour of this page**.
* **Case Manager:** the help tip footer, a view menu item after Keyboard shortcuts, the About
  dialog's button (the dialog closes first) and the empty pane's link until the triage tour is
  taken, all **Take the triage tour**.
* **Chat:** the prompt library filtered to app help shows "New to chat?" and **Take the chat
  tour** (the library closes first).
* **What's new:** a highlight's `tour` field gives **Take the tour** in the dialog (in place of
  Open; the dialog closes, writes the marker, then starts it) and on the page (`HighlightRow`).
* `TourStart` labels itself by state with `useTourInProgress`, and takes `labelFor` for the name
  "{words}: {for}".

#### Release notes generator

`scripts/build_release_notes.py`: highlights take `tour` (a catalogue id from
`webui/src/soc/tours/catalog.json`, or null); a highlight naming both `open` and `tour` is
refused, as is an id outside the catalogue; every output highlight carries `tour`, and the Help
Center page is unchanged by it. Seven tests in `scripts/test_build_release_notes.py`
(`TourFieldTests`); `release-notes.gen.json` regenerated (every highlight `tour: null`).

#### Docs

`docs/getting-started/tours.md` **Guided tours** (Get started, after Your first case; a line in
Choose a path): the seven tours, where to start one, the one offer and where its switch is (W13),
keyboard, phones, Demo mode and what is recorded. `reference/api.md`: the audited list names
`misc.whats_new_seen` and `misc.tours_seen`. `USAGE.md`: a Guided tours paragraph.
`development/ui-standard.md`: a Guided tours section (non-modal, anatomy, anchors, copy, the one
offer, entry points, the review checklist item). `development/design-system.md`: the engine is a
Console module, not an export. Knowledge corpus regenerated (1,549 chunks); the console map is
unchanged.

### The anchor audit (TOUR-D23)

The step copy is written against the pages as they are on `5dc9b92e`. Each Console label a step
quotes is in `tours/__tests__/tour-labels.ts` with the file that draws it, and the copy guard
checks both ends. Changes from the SPEC drafts:

* **chat.starters**: the suggestions are worked out from cases and the Console's own figures, and
  nothing is spent until one is asked (the SPEC said "from your work" only).
* **logs.query**: names the operators and **Query syntax** (the bar's help link).
* **logs.sources**: titled "One query, every source"; the Logs page has no source picker, a query
  runs on every readable source unless it names one with `@source`.
* **logs.chart**: quotes **Split by**, **Level**, **Kind** (alert, event or undeclared) and
  **Source**.
* **sources.figures**: required, with the first-run panel as its fallback and its own copy.
* **sources.page**: the tabs a source's page has now (overview, events, test, configuration and
  history; feeds and fields for a pull source).
* **sources.test**: "Its last test" on the list's Last test cell; the Test tab is named, since
  "Test connection" exists only in the add flow. Dropped on phones (the cell is not shown).
* **sources.connectors**: names presets and **Where do I find this?** (KGD), with the Demo and
  no-grant variants (**Browse connectors**, **Ask a SOC administrator to connect one.**).
* **runbooks**: the trials grant variant quotes **In trial (not published yet)** in **Start
  runbook** (RBT); the library grant variant for `settings:manage` names **How a runbook is
  chosen** in Settings under Integrations, Runbooks (RBS); runs quotes the RBS-D24 sentence word
  for word.
* **hunts** (W10, WAVE2 6): the state step anchors on the page title row outside Demo mode; in
  Demo mode it is dropped and a **Sample reports** step anchors on the page's Demo notice
  (`hunt.demo-note`). Tabs, days, the report summary and the lead actions follow.
* **KGD**: no step points at a key guide. The connectors step names the guide's trigger words, so
  no `data-key-guide` anchor is needed.

### Deviations from the SPEC

* **The gate's shape (TOUR-D6, W15).** The store lives in the lazy hosts module, not the gate, and
  the loader in the start module; the gate holds only a wake flag and one import. Measured below.
* **The shared chunk** (`entry-*.js`, 7,406 B) holds, besides `entry.ts` (1,220 B), the hosts
  (704 B), `onboarding.ts` (2,566 B), the engine copy (1,331 B), storage (857 B) and the catalogue
  (422 B); `TourStart` is its own 1,365 B chunk. `entry.ts` and `TourStart` together are 2,585 B,
  inside SPEC 11's 4,000 B.
* **The host chunk** is 37,382 B against SPEC 11's 34,000 B: the seven definitions are 12,676 B of
  it, the engine 24,706 B. Splitting the definitions into per-tour chunks would add a load before a
  tour's first step; left as it is and recorded.
* **`chat.starters`** is on the list, not on each card; **`logs.fields`** on the Fields panel in
  `LogsExplorer.tsx`, not in `FieldSidebar.tsx`; `cm.scopes` on the band row.
* **Component tests.** The case keys with a step shown are in `CaseDetail.tour-keys.test.tsx`
  (Alt+2 from the page and from the step, `]` from the step, `a` typed in the step); Case
  Manager's entry points in `CaseManager.tours.test.tsx`. `/` focusing the queue search with a step
  shown is not tested separately. The composer, rail flyout and hover card cases rest on the shared
  modal checks part 1 pins (`tour-keys.test.tsx`: `blockingDialogOpen`, `anyLayerOpen` and no
  `[role="dialog"][data-state="open"]` while a step shows) and on the browser pass (Escape in the
  composer).
* **Found by the browser pass:** the ring followed a target that moved while the report loaded
  above it, which counted as a layout shift on the hunts tour at 390 by 844. The ring is now
  placed with a transform, and each step is its own element (keyed by its id), so a slow step
  swaps in rather than resizing or moving the previous one.

### Measurements

#### Entry chunk (stamped: `TLSOC_VERSION=0.2.2`, `TLSOC_RELEASE_CHANNEL=testing`, a 40 character SHA, an ISO date)

| Tree | Entry | Delta |
|---|---|---|
| Base `5dc9b92e` | 309,954 B | |
| Gate only (`2a238fd0`, scratch `vite build`) | 310,128 B | +174 B |
| With the entry points (`6fef09ec`, `npm run build`) | 310,355 B | +401 B |
| Start module and hosts as one chunk (`54fd43b9`, `vite build`) | 310,220 B | **+266 B** |
| Final tree (`npm run build`) | 310,220 B | **+266 B** |

Per file through the source map at the final tree: `WhatsNewGate.tsx` +111, the preload map
(unmapped) +58, `registry.tsx` +38, `main.tsx` +36, `AppShell.tsx` +23. Inside W15's 400 B and its
350 B aim. The growth from +174 B to +401 B was the preload map: every lazy page that imports a
tour control listed three tour chunks (`entry`, `OnboardingHosts`, `attr`) beside `TourStart`;
building the start module with the hosts and writing the step attribute out in the case page left
one. Gate variants measured on this tree (scratch, `vite build`):

| Gate variant | Entry delta |
|---|---|
| SPEC 5.4 folded gate (the store in the gate, two boundaries) | +499 B |
| The same with a counter for the store (the TOUR-D6 fallback) | +535 B |
| One lazy hosts module holding the store, the gate a wake flag (as committed) | +174 B |

`bundle-first-paint.test.ts` with `REQUIRE_DIST_BUILD=1`: 43 of 43, the two new tour cases among
them (no tour module on the first-paint graph; the hosts and the host lazy and never
modulepreloaded; no tour words in the entry; no release note and no What's new host module in the
host chunk).

#### Lazy chunks (final tree)

| Chunk | Size | Holds |
|---|---|---|
| `TourHost-*.js` | 37,382 B | the engine 24,706 B, the seven definitions 12,676 B |
| `entry-*.js` | 7,406 B | `entry.ts` 1,220, `onboarding.ts` 2,566, `copy.ts` 1,331, `storage.ts` 857, `OnboardingHosts.tsx` 704, `catalog.ts` 422 |
| `TourStart-*.js` | 1,365 B | the start control |

#### Browser pass

[`MEASURE.md`](MEASURE.md), with [`measure-tours.mjs`](measure-tours.mjs): every tour at 1440 by
900 and 390 by 844, light and dark, started from the Help Center (28 runs, 138 steps): axe 0 in
every step, the ring on its anchor to 0 px with no edge covered, no layout shift from the tour,
focus on every step title, every run ending on Done. Alt+2 and `]` from a triage step, Escape in
the chat composer, reduced motion, forced colours, the two short windows, the offer with Alt+T on
Overview and no offer on Chat at 390 all pass.

#### Tests and gates

* New Vitest files: `tours/__tests__/defs.test.ts` (15), `tour-anchors.contract.test.ts` (10),
  `tour-copy.guard.test.ts` with `tour-labels.ts` (27), `pages/__tests__/CaseManager.tours.test.tsx`
  (4), `CaseDetail.tour-keys.test.tsx` (5), `Docs.tours.test.tsx` (4),
  `__tests__/command-palette.tours.test.tsx` (4), `chat/composer/__tests__/PromptLibrary.tours.test.tsx`
  (3), `whats-new/__tests__/dialog.tour.test.tsx` (3), `highlight-row.tour.test.tsx` (3),
  `components/__tests__/PageHeader.help-footer.test.tsx` (4); added cases in `gate.test.tsx` (the
  renamed gate: a request, a stored offer, neither, a failed tour chunk, two boundaries),
  `catalog.contract.test.ts` (the Help Center page names every tour and where the switch is),
  `entry.test.tsx` (a lost host chunk) and `bundle-first-paint.test.ts` (two tour cases).
* Full Console suite (`npm run test:strict`), run twice: 12,863 passed, 1 skipped / 1,067 files
  both times. Each run's strict gate stopped on one act() warning on stderr from a different file
  part 2 does not touch: `pages/settings/__tests__/runbooks.test.tsx` ("A suspended resource
  finished loading inside a test") in the first, `pages/casedetail/reads/__tests__/InvestigationReads.test.tsx`
  ("An update to SelectItemText ... was not wrapped in act") in the second. Each ran clean alone
  three times out of three: timing under the full suite's load, handed to the orchestrator.
* `tsc --noEmit` clean; eslint on every changed file clean; `npm run gates` (37 tokens, contrast on
  430 axes, CVD, login accents) passed; `check:types` no drift; `docs:check`, `check_docs.py` (103
  pages), `build_app_knowledge.py --check` (1,549 chunks), `check_version.py`,
  `build_release_notes.py --check` and `check_ci_contract.py` pass.
* Backend (offline, proxy and AWS variables unset): `test_round21_tour_prefs.py`,
  `test_round16_whats_new.py` and `test_app_knowledge.py`, 269 passed;
  `scripts/test_build_release_notes.py`, 24 passed.
* No em or en dash in any added line or commit message since `5dc9b92e`;
  `engine/case_manager.py`, `engine/risk.py` and `engine/signatures.py` unchanged against
  `92ace0fe`.

### Screenshots

The pass's 155 screenshots are in the scratch area, `shots/TOUR-p2/` (one per step per run, named
`<theme>-<width>-<tour>-<n>-<title>.png`, plus `extra-*` for the other checks). For What's new:
`light-1440-case-manager-01-your-queue.png` and `dark-1440-case-manager-01-your-queue.png`, the
triage tour's **Your queue** step.

### Hand-off to REC

* **CHANGELOG** `[Unreleased]`: "Guided tours: seven short tours of the Console, started from the
  Help Center, search, page help, Case Manager, the Chat prompt library or What's new; one offer to
  new accounts", and the contracts: the three `misc` keys (part 1), the `tour` field of release
  notes (a catalogue id; not with `open`), and the gate renamed `OnboardingGate`, with the tour
  request store in the lazy `whats-new/OnboardingHosts.tsx`.
* **What's new 0.2.2**: the SPEC 13 highlight (id `guided-tours`, kind `new`, area `help`, title
  **Guided tours**, its summary, `tour: "console"`, `help: "getting-started/tours/"`) with the two
  **Your queue** screenshots above; then `scripts/build_release_notes.py` (the generator checks the
  `tour` id against `catalog.json`).
* **Known limitations**: no screen reader pass in the sandbox; a tour cannot be opened from a link;
  phones drop the steps whose anchors live in the menu or are not shown; the triage tour opens the
  first case in the queue when none is open; existing accounts are not offered a tour; after the
  setup wizard the offer waits for the next page load; two tabs finishing tours at the same instant
  can still race; the host chunk is 37,382 B against the SPEC's 34,000 B.
* **ROADMAP**: tour links (a tour opened from a URL or the installed Help Center); a getting-started
  checklist for administrators; hotspots for new features; tours for Settings and Analytics; a key
  guide step on a source's Configuration tab; per-tour definition chunks if the host chunk grows.
* **AGENTS.md**: layout lines for `webui/src/soc/tours/**`, `webui/src/soc/onboarding.ts` and
  `webui/src/soc/whats-new/OnboardingHosts.tsx`; `WhatsNewGate` becomes `OnboardingGate` in the
  layout and Round 16 lines (the gate is a wake flag and one import; the store is in the hosts
  module); the three `misc` keys and the stamps; the round bullet.
* **ENTRY-LEDGER** row: `TOUR part 2 | 309,954 B | +266 B | 7,406 B and 37,382 B lazy | measured on
  the final r21/tour tree; one shared start chunk keeps the preload map to one name`.
* **Docs** written here: `getting-started/tours.md`, the `mkdocs.yml` entry, the index line,
  `reference/api.md`, `USAGE.md`, `ui-standard.md`, `design-system.md`.

## Part 2 review

Two independent reviews of `d4234f49` (contract, correctness and the non-negotiables; experience,
copy, accessibility, loading and grammar in a browser on a seeded Demo). Each finding was checked
here by reading the code and, where a test can hold it, with a test that fails on `d4234f49` and
passes after (run on a scratch copy of `d4234f49` with the new tests in place: 31 failed there).
The fixes are commits `5152d4ef` (engine), `57ee28a8` (definitions, anchors and copy), `a67dad2c`
(Case Manager and help tip focus), `b134744f` (tests), `e4fe3103` (docs, knowledge and the measure
script) and `48be2605` (two phone targets the browser pass found after the fixes).

### Verdicts

| Id | Verdict | Resolution |
|---|---|---|
| TR2-C1 | Confirmed (a missing test) | `whats-new/__tests__/host.tour.test.tsx`: Take the tour writes the marker, then starts the tour only once the write settled (a deferred write holds it back); a failed write still starts it and keeps this browser's copy; a re-open with the marker current starts it at once and writes nothing. Both of the reviewer's mutations (the start removed, the start before the write) now fail it. |
| TR2-C2 | Confirmed | Three changes. Hunts: the phone's day list carries `hunt.days`, with a phone copy. Sources: a new step flag, `needsAnchorOf`, drops the list, page and last test steps when the coverage figures resolve through the first-run panel, so a first run goes from that panel to Add source with no wait. Every tour: an optional step gives up after 1.5 seconds once no region of `#socMain` is `aria-busy` (the full 4 seconds while one is), so the hunts phone run, a viewer without the Trials panel and an open conversation no longer stall. Runner, planner, anchors and host tests (`tour-host.review2.test.tsx`). |
| TR2-C3 | Confirmed | `planFromOpenCase` (pure, `plan.ts`): a tour with an `opensCase` step started on its page with a case open, none of whose queue steps can be on screen (no element of their anchors or fallbacks is laid out: below the 1280px split, or the queue folded), starts at the first `needsCase` step. Browser: at 1100 by 800 with a case open, the triage tour opened on What the agent found, Step 1 of 4, in 302 ms. |
| TR2-C4 | Confirmed | Case Manager's page key handler returns for a key typed inside `[data-tour-step]` (the attribute written out, as `CaseDetail.tsx` does), so `/`, `?`, `[`, J and K typed in a step stay with it; Alt with a digit and `]` still reach the case through `CaseDetail`. Test in `CaseManager.tours.test.tsx`; browser: `/` and `?` in a step left focus in the step and opened nothing, `/` in the page focused **Search case queue**. |
| TR2-C5 | Confirmed, recorded | The welcome now reaches the screen through the onboarding hosts chunk, one serial load more than in Round 16, and a failed load of that chunk withholds the welcome until the next page load as well as the tours. The price of the +266 B gate; recorded here. Gate test: a failed hosts chunk renders nothing and throws nothing. |
| TR2-C6 | Confirmed (missing tests) | Written: `chat/composer/__tests__/Composer.tour-escape.test.tsx` (Escape in the composer stops a running turn, the step stays), `__tests__/nav-rail.tour-escape.test.tsx` (Escape closes a keyboard flyout and a pointer flyout with a step shown) and `components/__tests__/CaseHoverCard.tour.test.tsx` (the card opens with a step shown). They pass on `d4234f49` too: the behaviour was right, they pin it. |
| TR2-C7 | Confirmed | The workspace decides: with no shortcuts and the triage tour taken, the empty pane passes no action, so `EmptyState` draws no blank row. Test counts the empty state's children. |
| TR2-C8 | Confirmed | `getting-started/tours.md`: page help names Logs, Sources, Runbooks and Hunts; Case Manager's help is in the queue band, or **About Case Manager** in its view menu when the band is narrow. |
| TX2-1 | Confirmed | On a phone the scope step points at the scope line at the top of the page (`ScopeLine.tsx`). The sheet docks under the top bar (`data-tour-dock="top"`, `sheetDock` in `place.ts`) when it would cover its target at the bottom and the top dock clears it entirely; a target neither clears keeps the bottom dock. After the fixes the pass found two tall phone targets still partly covered; the verdict step now rings the Summary's verdict instrument and the suggestions step the first card (with a phone copy). `measure-tours.mjs` now fails a step that covers its target or a card over the top bar, and no longer counts the step as an uncovered ring edge. |
| TX2-2 | Confirmed | The anchor wait's clock does not run while the routed page's Suspense fallback is in `#socMain` (`hold`, at most 20 seconds), and a required step shown as missing polls for its anchor every 500 ms and is placed by it when it appears (`RECOVERED` in the runner, travel `recover`: no focus move). The card is placed with a transform, as the ring is, so the move is no layout shift and focus stays. Browser at 500 kbit/s with 400 ms latency: the triage tour's first step showed at about 10 s, on its anchor, with no missing line. |
| TX2-3 | Confirmed | `placeCard` takes a minimum top: the top bar's 56px plus 16px for a target below the bar (`cardMinTop`), 16px only for a step on the bar. Place and host tests; in the pass no card covered the bar. |
| TX2-4 | Confirmed | `resolve` returns the anchor's element as `region` beside the ring target, and the host reveals the region, so a panel near the foot of the page scrolls into view with its body; the ring stays on the title row. Host test. |
| TX2-5 | Confirmed | `case-manager.meta` uses `cm.verdict` on a phone, the Summary's verdict instrument (`SituationBand.tsx`); the risk instrument follows it. |
| TX2-6 | Confirmed | Logs steps titled **Over time** ("It counts the matching records. Split by Level, Kind (alert, event or undeclared) or Source, or drag across the bars to look at that span.") and **Open a row**. |
| TX2-7 | Confirmed | The offer bullet now reads "shows at most three times, once per browser tab, until you start the tour or choose **Don't show again** (**Not now** hides it in that tab only)"; USAGE and the UI standard follow; knowledge regenerated. |
| TX2-8 | Confirmed | In a help tip, `TourStart` passes the popover's trigger as the invoker (`popoverTriggerOf`, by the trigger's `aria-controls`), since the start button goes with the tip. Tests in `PageHeader.help-footer.test.tsx` and `CaseManager.tours.test.tsx`; browser: Escape in the Logs tour returned focus to **About Logs**. |
| TX2-9 | Confirmed | The host keeps a polite `role="status"` region mounted and fills it with the progress line and the step title when a step is reached `quiet` (the person opened a case) or `resume` (a modal closed); it clears on a focus move. Host test. |
| TX2-10 | Confirmed | `chat.history` moved from the rail's New chat row to the conversation list (`HistoryRail.tsx`). |
| TX2-11 | Confirmed | Titled **Last test**, the column's own label (added to `tour-labels.ts`). |
| TX2-12 | Confirmed (dots) | The current dot is `forced-colors:bg-[Highlight]`, the others `bg-muted-foreground/40` with `forced-colors:bg-[GrayText]`. The filled Next button's edge in forced colours is the shared Button primitive's, W14's wave 3 leftover; not changed here. |
| TX2-13 | Confirmed | Console copy: "Your real cases are hidden and untouched, and nothing here costs money", "The Triage a case tour walks through it", "Type “tour”" (and on a phone "Search for “tour”"). |
| TX2-14 | Confirmed | With TR2-C8; and Chat reads "On a new chat, choose **Learn the app**, or open the prompt library and choose the **App help** filter". |

### Deviations added by the fixes

* **How long a step waits.** SPEC 5.6.1's four seconds now count from when the routed page has
  drawn (held at most 20 seconds), and an optional step gives up after 1.5 seconds once nothing in
  the main region is `aria-busy`.
* **A missing step recovers.** SPEC 5.5 shows a required step with no anchor centred for good;
  it is now placed by its anchor if one appears while it shows (runner row `RECOVERED`).
* **`needsAnchorOf`.** A new step flag beside `needsCase`: dropped when the named earlier step
  resolved through a fallback. Used by the Sources tour only.
* **A triage tour started with a case open** and the queue out of sight starts at the case.
* **The phone sheet can dock at the top** (SPEC 5.6.2 has it at the bottom only); the desktop card
  never rises over the top bar for a page target; card and ring are both placed with a transform.
* **Phone anchors:** `cm.verdict` (the Summary's verdict instrument) and `chat.starter` (each
  suggestion card) are new, and `chat.scope` is also on the phone's scope line, `hunt.days` also on
  the phone's day list.
* **A live region** (`data-tour-announce`) stays mounted while the host is; it speaks only for a
  step reached without a focus move.
* **TOUR-D25 on Case Manager's page keys.** Keys typed in a step never reach them.

### Measurements and gates after the fixes

* Stamped `npm run build` (`TLSOC_VERSION=0.2.2`, `testing`, the 40 character id of `48be2605`, an
  ISO date): entry chunk **310,220 B**, +266 B over `5dc9b92e` as before (the fixes add nothing to
  the entry). `bundle-first-paint` with `REQUIRE_DIST_BUILD=1`: 43 of 43.
* Lazy chunks: `TourHost` **40,626 B** (37,382 B before: the wait, recovery, dock, minimum top,
  live region and start-at-the-case logic, and the new copy), `entry` 7,406 B (unchanged),
  `TourStart` 1,600 B (1,365 B before: the popover trigger lookup).
* Console: `npm run test:strict` on `48be2605`: **12,900 passed, 1 skipped / 1,072 files**, the
  strict stderr gate passing (no act() warning this time). `tsc --noEmit` and eslint on every
  changed file clean; `npm run gates` passed; `check:types` without drift.
* Docs: `check_docs.py` (103 pages), `docs:check`, `build_app_knowledge.py --check` (1,549
  chunks; regenerated), the console map unchanged, `check_version.py`, `build_release_notes.py
  --check` and `check_ci_contract.py` pass.
* Backend (offline, proxy and AWS variables unset): `test_round21_tour_prefs.py`,
  `test_round16_whats_new.py` and `test_app_knowledge.py` 269 passed; `scripts/test_build_release_notes.py`
  24 passed.
* No added line or commit message since `5dc9b92e` carries an em or en dash; `engine/case_manager.py`,
  `engine/risk.py` and `engine/signatures.py` are unchanged against `92ace0fe`.

### Browser pass after the fixes

`measure-tours.mjs` (now with the cover and top bar checks, and the pointer rested on the step
before each reading) on a production build of `48be2605` against a fresh seeded Demo started from
this worktree: 28 runs and 140 steps at 1440 by 900 and 390 by 844, light and dark, every run ending
on Done, **0 failures**: axe 0 inside every step, the ring 0 px off its anchor with no edge covered
(the step included), no step over its own target, no card over the top bar, no layout shift from
the tour, focus on every step title. The hunts tour now has its days step on a phone (5 steps). The
extras pass as before: Alt+2 and `]` from a triage step, Escape in the chat composer, reduced
motion, forced colours, 320 by 256 and 1280 by 450, the offer with Alt+T on Overview, no offer on
Chat at 390. Extra checks for these fixes, in a scratch script: focus back on **About Logs** after a
help tip start, `/` and `?` kept by a Case Manager step, the triage tour started at 1100 px with a
case open, and the throttled first step (all above). The first pass of the run stopped on a page
hover tip left open over Done by the pointer resting where the last Next was; the script now rests
the pointer on the step, as a reader would. Screenshots: `shots/TOUR-p2/fix/` in the scratch area,
with `light-1440-case-manager-01-your-queue.png` and `dark-1440-case-manager-01-your-queue.png` for
What's new (taken after the TX2-2 fix, as the review asked). The Demo, the preview and the temporary
`backend/.venv` link were stopped and removed.

### Left for the orchestrator

* The host chunk is now 40,626 B against SPEC 11's 34,000 B (37,382 B at the part 2 build).
  Splitting the seven definitions into per-tour chunks would take about 13 KB off it at the cost of
  a load before a tour's first step.
* TR2-C5's trade-off (the welcome rides on the hosts chunk) is recorded; a ruling if it should not.
* The filled Next button's edge in forced colours (TX2-12, W14) stays with wave 3's leftovers.

## Integration fixes

The integration review of `30560754` found that W10's guard was hollow (TST-3): the first-step
table in `defs.test.ts` checks names only, `tour-anchors.contract.test.ts` checks that a literal is
in a file, and no test renders a page while its first read is pending. The chat tour showed the
gap: its first anchor, `chat.composer`, sits in the dock, which CHATUI keeps `invisible` while the
chat layout is pending (the conversation list loading, at most 1,000 ms), so the step waited for the
list. SIGNOFF I5 rules that the first step resolves while the layout is pending, its anchor drawn
visible then.

* **The chat tour opens on the title band, then rings the composer.** A new first step,
  `chat.conversation`, anchors on `chat.title`, the conversation's title column in
  `chat/workspace/ThreadToolbar.tsx` (side `bottom`), with copy about the conversation the band
  titles: **This conversation** / **A conversation keeps your questions and the assistant’s
  answers together. The assistant only reads: it never changes a case or a setting.** The second
  step, `chat.ask`, keeps the SPEC's anchor, `chat.composer` (side `top`, `data-tour` on the
  composer frame in `Composer.tsx`), and its title **Ask in plain language**, with the body
  **Ask about cases, logs, metrics or the Console itself. Answers can be wrong, so check the
  evidence it cites.** The tour is six steps on a new chat; with a conversation open the optional
  start screen steps are skipped. Drawing the composer visible during the pending layout was
  measured and not taken: in the seeded Demo, with the conversation list held 1.8 s, the hidden
  composer sits at top 794 px at 1440 by 900 and moves to 350 px when the start layout is chosen
  (739 px to 718 px at 390 by 844), while the title band is visible and stays at 70 px (59 px)
  throughout. The band is drawn on the page's first render, so CHATUI's pending layout is
  unchanged for everyone and nothing shifts. A fallback from the composer to the title band was
  not taken either: fallbacks resolve from 300 ms into the wait (`anchors.ts`), so the first step
  would not resolve at once (W10).
* **Each ring shows what its copy describes (integration verifier V-CON-1).** The first fix of
  this section moved `Ask in plain language` itself onto the title band with its copy unchanged,
  so the card asked a person to type while the ring sat on the conversation's title, and no step
  rang the composer. The split above fixes that; a rendered case in
  `first-step.render.test.tsx` lets the layout settle (the 1,000 ms ceiling passes with the list
  held) and asserts that the step titled **Ask in plain language** resolves inside
  `[data-testid="composer-frame"]` and that the first step rings the title band and names the
  conversation; it failed on the tree before the split. The tables of the seven tours and the
  anchors above record part 2. The lazy `TourHost` chunk grows by 175 B for the added step (40,626
  B to 40,801 B, stamped build), against the figure W21 records; the entry chunk is unchanged at
  310,261 B.
* **A rendered test holds W10 on every first page.** `tours/__tests__/first-step.render.test.tsx`
  holds every read (`fetch` never answers), renders Case Manager, Chat (with the clock held, so
  the layout stays pending), Logs, Sources, Runbooks and Hunts (in and out of Demo mode), takes
  each tour's first anchor from the real plan and asserts that it exists, is not inside
  `.invisible`, `[inert]` or `[aria-hidden="true"]`, and that `findVisible` resolves it; a last
  case fails if a tour with a page has no rendered test (the Console tour opens centred). On the
  tree before this fix the Chat case failed (`chat.composer` inside the hidden dock) and the other
  seven passed.
* **Browser check.** Starting Ask the assistant from the Help Center with the conversation list
  held 1.5 s, the first step showed at 312 to 518 ms, while the layout was still pending (it
  ended at 1,282 to 1,496 ms), and its ring stayed at the same place when the layout resolved, at
  1440 and 390 in both colour schemes, with axe reading 0 inside the step. After the V-CON-1
  split, in the same start with the list held 1.5 s and the theme set explicitly (the seeded
  Demo's branding defaults to dark, so the browser's colour scheme alone does not give the light
  theme): **This conversation** showed at 298 to 321 ms while the layout was pending (it ended at
  1,278 to 1,297 ms), its ring stayed on the title band at one place, and **Next** put **Ask in
  plain language** (Step 2 of 6) with its ring around the composer frame, at 1440 and 390, light
  and dark, axe 0 in both cards.
