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
