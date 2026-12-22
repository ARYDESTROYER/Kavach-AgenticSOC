# TOUR: an in-app guided product tour for the Console

> Copied into the repository from the Round 21 research area. Screenshots were taken in the
> seeded Demo and are not kept in the repository, except the curated ones under `img/`;
> a screenshot name below names the original capture. Research scripts and prototypes stayed
> outside the repository.

Research id: TOUR. Round 21 discovery. Ask: "A guided tour as well please."

Read-only research on the tree at `dfbcd6bf` (Testing, "release: re-date Agentic SOC 0.2.1 to
2026-12-22"). Screenshots were taken in the shared seeded Demo; one is kept under `img/`. No repository file was changed.

---

## 1. Summary and recommendation

The Console has strong *reference* onboarding (the setup wizard, the Help Center, What's new,
page help tips, `Callout intro` notices, the command palette, Demo Mode) but nothing that
*shows* a person where things are inside the live product. Typing "tour" in the command
palette today returns only "Search chats" and "Ask AI" (`palette-tour-query-today.png`).

Recommendation: build a small, lazy, **non-modal coach-mark tour engine** on the existing
Radix Popover and design tokens (no new dependency), driven by **tour definitions as data**,
anchored to elements through a **`data-tour` attribute registry** with a contract test, and
offered **once, automatically, only to new accounts** (everything else is pull: Help Center,
command palette, the page help tips, the Demo chip, What's new). Per-person state is two small
keys in the existing `UserPrefs.misc` bag (`tours_seen`, `tours_auto`) plus a one-shot
`tours_offer` stamp set when an account is created. No analytics; the completion or
dismissal marker is audited through the existing personal-preferences path, exactly like the
What's new acknowledgement and dismissed intros.

Scope for this round (section 18): the engine, the entry gate, the per-person keys, the
first-run tour ("Get to know the Console") and the triage tour ("Triage a case"), plus the
Chat and Logs tours, which complete the analyst loop (queue, case, chat, logs). Sources,
Runbooks and Hunts tours are fully specified here (section 8) and are data-only additions
once the engine has passed review: in this round if capacity allows, else next.

Hard constraints respected: no new npm runtime dependency; no model call (#6); tour text is
static, trusted bundle copy and never interpolates log or case values (#9); copy never says
the AI closes a case, the close decision is code against the policy (#3); storage stays in
the existing `user_prefs` KV document (#12); Demo Mode runs every tour at $0; the tour is never
in the entry chunk except a gate of a few hundred bytes (section 14).

---

## 2. What onboarding exists today

| Surface | Where | What it does | Relevance to a tour |
|---|---|---|---|
| Setup wizard | `webui/src/soc/pages/Wizard.tsx` (four stages: Workspace, Data sources, AI runtime, Review and launch) | First-run configuration, eager in the entry (owns first paint). `ui-standard.md` "Guided setup workflows" is its contract. | The tour starts *after* it: the wizard's `onComplete` already stamps `whats_new_seen` in `App.tsx`; it would also stamp the tour offer. |
| What's new | `webui/src/soc/whats-new/*` (entry gate `WhatsNewGate.tsx` about 359 B; lazy `WhatsNewHost`, `WhatsNewDialog`, `decide.ts`, `notes.ts`) | A modal welcome once per release-notes update, marker `misc.whats_new_seen`, switch `misc.whats_new_auto`. Host waits 1.5 s after the shell paints, never over a record deep link, never over another open dialog (`anotherDialogOpen()`), writes the marker once through the audited prefs route, keeps a localStorage mirror when the save fails. | The model to copy for the tour gate and host, and the main sequencing partner (section 11). Highlights carry `open` (a page) and `help` (a Help Center path); a `tour` field would let a highlight start a tour. |
| Help Center | `webui/src/soc/pages/Docs.tsx` (footer nav item `docs`) + MkDocs bundle under `/docs/<major.minor>/` | Discovery hub with a "Get started" guide (`help-center-today.png`). | The natural home of a "Guided tours" panel listing every tour the viewer can take, with its state. |
| Command palette | `webui/src/soc/components/CommandPalette.tsx` (lazy, mounted once by `AppShell`) | Pages, Settings sections, cases and sources, quick actions (New chat, theme, Settings, Enable demo mode). | Add "Take a tour" actions; the palette is lazy so this costs no entry bytes. |
| Page help tips | `PageHeader` renders `HelpTip` ("About <page>") with `alwaysPopover`; `HelpTip` already supports a `footer` action row | Explains a page. | Contextual pull entry: "Take the tour of this page" in the footer, for pages that have a tour. Case Manager and Chat have no page header (Round 16 and Round 20), so they get their own entry (section 10). |
| `Callout intro` | `webui/src/design-system/callout.tsx`, `misc.dismissed_intros` (at most 50 ids, audited) | One-off first-run explanation on a page, dismissed once. 5 ids in use. | Right tool for a single page notice; a tour is a different tool (several anchored steps). Do not duplicate one with the other. |
| Demo Mode | `webui/src/soc/demo.tsx` (`DemoProvider`, `useDemo`, `useDemoGuard`), `DemoIndicator.tsx` chip and popover in the top bar | Seeded, isolated, $0 tenant; real writes are guarded. | The best place to take a tour (pages have data). Tours must adapt where Demo hides controls (Add source, New runbook). |
| Empty states | `EmptyState.tsx`, the Case Manager counted empty pane, Overview's "Connect a source" | First-use guidance per page. | Entry point on Case Manager's empty pane; on a fresh install with no cases, the triage tour needs data-free copy. |
| Chat "Learn the app" | Chat category pill; `backend/app/knowledge/` Help Center corpus, $0 answers | Answers "how do I" questions from the bundled docs. | The tours page in the Help Center goes into the knowledge corpus so chat can answer "how do I take the tour". |

There is no `data-tour` or similar attribute anywhere in `webui/src` today; anchors in this
research use existing `data-testid` values and accessible names as stand-ins.

---

## 3. Outside research

### 3.1 Patterns and evidence

- **Push versus pull.** Nielsen Norman Group: tutorials shown at launch are "pushy, devoid of
  context, and intrusive"; people skip them and forget what they saw ("paradox of the active
  user"). Pull revelations (help that appears in context or on request) work better.
  Recommendations: make help easy to dismiss and easy to find again from a persistent entry
  point; use walkthroughs sparingly and make them interactive; skip obvious elements.
- **Length and trigger.** Chameleon's benchmark data across millions of tour interactions:
  completion falls with every added step (three-step tours around 72% in their 2025 figures,
  seven-step tours around 16%; 2023 data put five steps at 21.6%); self-serve (user-started)
  tours have a 123% higher completion rate than automatic ones; progress indicators raise
  completion by 12% and cut dismissals by 20%. UserGuiding's 2026 benchmark found a much
  lower median and no difference between 2 to 3 and 4 to 6 steps, so treat the exact numbers
  as directional: short, user-started, with a visible "2 of 5".
- **Persistent, non-modal app tours (Chrome guidance).** Use a manual (not light-dismiss)
  popover anchored to the feature; start each step with a heading, `role="dialog"` with
  `aria-labelledby`; move focus into a step the person opened, but "focus must not be moved
  to these popovers on page load"; on dismissal return focus to the related control; content
  must make sense on its own; respect WCAG 2.4.11 Focus Not Obscured, 1.4.4 resize, 1.4.10
  reflow (320 by 256 viewport) and 1.4.12 text spacing; a fixed bottom sheet is a valid
  small-screen fallback.
- **WAI-ARIA APG.** Modal dialogs make the rest of the page inert and contain Tab; setting
  `aria-modal="true"` on something that does not behave modally harms screen-reader users.
  Initial focus goes to the first focusable element, or to a static element (`tabindex="-1"`)
  at the top when the content is prose; on close, focus returns to the invoker or, if it is
  gone, to a logical place in the workflow.
- **Teaching popovers (Microsoft Fluent).** A programmatically shown teaching popover must
  announce its purpose on launch; carousel page changes are announced; previous and next
  buttons in the footer.
- **Atlassian.** Its old onboarding Spotlight component is deprecated in favour of a new
  Spotlight (beta) for "focused messages to multi-step tours"; the old component exposed a
  focus-lock switch, a sign that blanket focus traps were a problem.

### 3.2 What the libraries do (and what we borrow)

We cannot add any of these (no new dependency rule), and Intro.js is in any case AGPLv3 or
paid commercial, which does not fit an Apache-2.0 product. Their feature sets define the
checklist for our own small engine.

| Capability | Shepherd (MIT) | Driver.js (MIT, about 5 kB gz) | Reactour (MIT) | Intro.js (AGPLv3 or paid) | Ours |
|---|---|---|---|---|---|
| Anchor by selector, element or function | `attachTo` (lazy, resolved at show time) | `element` string, element or function | `selector` | `element` | Anchor id resolved at show time through the `data-tour` registry, with per-layout alternatives and a fallback anchor |
| Missing anchor | Centred step, or `waitForElement` ms, or `skipMissingElement` | Centred popover, `waitForElement`, `skipMissingElement`, `onElementMissing` (stay, previous) | Re-measures on `mutationObservables` | Floating step | Wait up to 4 s (MutationObserver + rAF), then fallback anchor, then skip (optional steps) or a centred step with a "not on screen" line (required steps) |
| Conditional step | `showOn()` | per-step hooks | `action` | none | Declarative `when`: grant, Demo on or off, layout, data present |
| Async before show | `beforeShowPromise` | `onHighlightStarted` | `action` | `onbeforechange` | `prepare`: navigate to the step's page, wait for the lazy chunk and the anchor, scroll it into view |
| Advance on an action | `advanceOn` (selector and event) | `advanceOn`, `onNextClick` | none | none | `advanceWhen` on route state only (for example a case opened), never on DOM events of write controls |
| Overlay | `useModalOverlay` with a cut-out | dim overlay, `stagePadding` | mask | dim overlay | A ring around the anchor plus an optional light dim that does not block the page (pointer-events none); no modal overlay |
| Target interaction | `canClickTarget` | `disableActiveInteraction` | `disableInteraction` | `disableInteraction` | Always interactive (non-modal) |
| Keyboard | arrows, Esc (`keyboardNavigation`, `exitOnEsc`) | arrows, Esc | Esc, arrows, focus lock (`disableFocusLock`) | arrows, Esc | Esc ends; Left and Right only while focus is in the step; no global key capture |
| Focus | not documented | `focus: popover, element, none`; returns focus only if it is still in the popover | focus lock | unmanaged | Focus the step heading for a started tour; never steal focus for the automatic offer; return focus on end |
| Accessible name | `title` via `aria-labelledby`, else `label` | close label | `ariaLabelledBy`, `closeButtonAriaLabel` | weak | `role="dialog"` (Radix Popover), `aria-labelledby` heading, `aria-describedby` body, no `aria-modal` |
| Progress | none built in | `showProgress` | dots | bullets | "Step 2 of 5" in text plus dots (dots `aria-hidden`) |

### 3.3 Options considered

| Option | Verdict |
|---|---|
| A. Modal tour (full overlay, focus trap, page blocked) | Rejected: blocks the real UI an analyst may need mid-step, invites a false `aria-modal`, and is the most intrusive push pattern. |
| B. Non-modal anchored steps (coach marks), user-started, one automatic offer for new accounts | **Chosen.** |
| C. Hotspot beacons (pulsing dots on new features) | Deferred: visual noise in a dense console; What's new already announces new features. |
| D. Getting-started checklist (connect a source, test it, open a case, ask chat) | Worth a follow-up for administrators of fresh installs; overlaps the wizard and Settings, Health; not this round. |
| E. Videos or animated GIFs in the Help Center | Cheap but stale quickly; screenshots already flow through the release pipeline. |

---

## 4. Design principles

1. **Pull first.** One automatic offer, for new accounts only, never in the same session as
   What's new; every other start is the person's choice.
2. **Short.** At most 6 steps per tour, most 5; a progress line on every step; chain tours
   ("Next: Triage a case") rather than make one long tour.
3. **Non-modal and harmless.** The page stays usable; the tour never clicks, types or saves
   anything; it only navigates and points.
4. **Each step stands alone.** Copy makes sense without the previous step, so a step can be
   skipped when its anchor is absent or the viewer lacks the grant.
5. **Truthful.** Copy follows the product's rules: the AI recommends, code decides closes
   against the policy; Demo data is sample data; no figures in copy that could go stale.
6. **Accessible by construction.** Keyboard, screen reader, reduced motion, forced colours,
   200% zoom and phones are part of the contract, tested.
7. **Free at first paint.** Only a tiny gate in the entry chunk.

---

## 5. Architecture

### 5.1 Modules

```
webui/src/soc/tours/
  start.ts            entry-safe store (no React): requestTour(id, opts), subscribe, read
                      (the rule-sheet-store pattern; a few dozen bytes)
  TourGate.tsx        entry gate (or folded into WhatsNewGate as an OnboardingGate):
                      renders the lazy host only when a tour was requested, the
                      one-shot `tour` route key is present, or the automatic offer applies
  -- everything below is one lazy chunk --
  TourHost.tsx        sequencer (What's new, other dialogs, record deep links), offer card,
                      runs the runner, writes the marker
  runner.ts           pure reducer: idle, offering, preparing(step), showing(step), ended
  plan.ts             pure: TourDef + context (grants, demo, layout, data) -> steps to show
  anchors.ts          resolve an anchor id to a visible element; wait, fallback, skip
  TourStep.tsx        presenter: Radix Popover (desktop) or bottom sheet (phone)
  Spotlight.tsx       ring (and optional dim) drawn over the anchor, aria-hidden
  defs/*.ts           one file per tour: steps, copy, grants, anchors
  copy.ts             shared strings (buttons, progress, "not on screen" line)
```

`TourHost` is mounted where `WhatsNewGate` is today (in `App.tsx` beside `ReauthDialog`), so it
is inside every provider (router, prefs, auth, Demo, theme) and only exists once the shell
shows: never over sign-in, the forced password change, MFA enrolment, setup or the wizard.

### 5.2 Types (sketch)

```ts
type TourId = 'console' | 'case-manager' | 'chat' | 'logs' | 'sources' | 'runbooks' | 'hunts';

interface TourDef {
  id: TourId;
  version: number;              // bump to offer a materially changed tour again
  title: string;                // "Triage a case"
  minutes: number;              // shown as "About 1 minute"
  page?: PageId;                // where the tour runs; absent = current page (shell tour)
  opts?: NavOpts;
  requires?: NavPerm;           // and pageOpenable(page) via the nav registry
  next?: TourId;                // offered on the last step
  steps: TourStepDef[];
}

interface TourStepDef {
  id: string;                   // "cm.scopes"
  anchor?: string;              // data-tour id; absent = centred step
  phoneAnchor?: string | null;  // null = skip this step on phones
  fallbackAnchor?: string;
  placement?: 'top' | 'right' | 'bottom' | 'left';
  title: string;
  body: string;                 // plain text, static
  variants?: { demo?: Partial<Copy>; noGrant?: Partial<Copy>; empty?: Partial<Copy> };
  when?: { perm?: NavPerm; demo?: boolean; layout?: 'desktop' | 'phone'; data?: 'cases' | 'sources' };
  optional?: boolean;           // skip (not centre) when the anchor is missing
  advanceWhen?: (route: RouteState) => boolean;  // e.g. a case is open
}
```

### 5.3 Presenter

- Desktop: `Popover` from `webui/src/ui/popover.tsx` with `modal={false}` and a
  `PopoverAnchor virtualRef` pointing at the resolved element. Radix Popper gives side and
  align with collision flip and shift, so the step never covers its anchor where room exists.
  `onInteractOutside` and `onFocusOutside` call `preventDefault()` (the step stays while the
  person works with the page, the "manual popover" behaviour); `onEscapeKeyDown` ends the
  tour; `onOpenAutoFocus` focuses the step heading (`tabindex="-1"`) for a tour the person
  started and is prevented for the automatic offer; `onCloseAutoFocus` returns focus
  (section 12). Radix Popover content already has `role="dialog"` and no `aria-modal`.
  Width 20 to 22.5rem, `overlaySurface` recipe, the Console's button variants, 8px grid.
- Phone (below `MOBILE_QUERY`, 767.98px): a fixed bottom sheet, full width, at most 45% of the
  viewport height, scrolling inside; the anchor is scrolled into the upper half before the
  sheet shows, so the focused or highlighted control is never hidden behind it (WCAG 2.4.11).
  Targets 44px. Same `role="dialog"` semantics.
- Spotlight: an `aria-hidden` fixed element with a 2px ring in `--ring` and an optional dim
  (`hsl(var(--shadow-color) / 0.18)` light, about 0.5 dark; the light-theme dim is almost
  invisible on the dark canvas, see `mock-queue-step-dark.png`). `pointer-events: none`, so the
  page stays fully usable. Repositioned on resize, scroll (capture) and ResizeObserver of the
  anchor. Forced colours: the dim is dropped and the ring uses `Highlight`.
- Layering: the step sits below modal dialogs and sheets (`z-40` against their `z-50`), and
  the host hides the step while any other dialog or sheet is open (the What's new
  `anotherDialogOpen()` check), resuming when it closes.

The mocks `mock-*.png` render this look on Console tokens (they are injected
DOM for illustration, not product code).

---

## 6. Anchors

### 6.1 Grammar and registry

- Attribute: `data-tour="<area>.<name>"`, lower case, the dismissed-intro alphabet
  (`cm.scopes`, `logs.query-bar`). One element per id per layout; a list row anchor names the
  first matching row (`cm.queue-row`).
- Anchor the **compact** element: a panel's header, not the whole panel. The Demo shows why:
  the Runbooks library panel is 1,730px tall, the Logs field sidebar 2,070px and the Chat
  history rail fills the height; a ring around them says nothing and the card has nowhere to
  go (`mock-runbooks-scrolled-light.png`).
- Entry-chunk elements (the shell: rail, top bar) reuse their existing, already tested
  `data-testid` values through an alias table in `anchors.ts`, so the tour adds **no entry
  bytes** for shell anchors: `nav-strip`, `nav-case_manager`, `nav-chat`, `nav-docs`,
  `top-bar-search`, `demo-indicator`, `release-badge`. The phone menu button ("Open
  navigation") gets a `data-testid` (it has none today).
- Lazy pages carry real `data-tour` attributes (a few bytes each in their own chunks).
- Contract test (`tour-anchors.contract.test.ts`): every anchor named by a tour definition
  appears in source as a `data-tour="..."` literal or in the alias table; every `data-tour`
  literal in source is used by some tour (no orphans); every step id is unique. This is the
  guard against silent drift when pages change.

### 6.2 Anchor inventory (from the Demo)

Boxes are CSS pixels at 1440 by 900 (`anchors.json`); screenshots `anchors-<tour>.png`.

| Tour | Step | Today's element | Proposed anchor |
|---|---|---|---|
| Console | rail | `[data-testid="nav-strip"]` (0,0 240x900) | alias `nav-strip` |
| Console | Case Manager | `[data-testid="nav-case_manager"]` | alias |
| Console | Workspace | `[data-testid="nav-chat"]` | alias |
| Console | search | `[data-testid="top-bar-search"]` (423,10 561x36) | alias |
| Console | Demo chip | `[data-testid="demo-indicator"]` | alias (Demo only) |
| Console | Help Center | `[data-testid="nav-docs"]` (8,856) | alias |
| Console (phone) | menu | `button[aria-label="Open navigation"]` | new `data-testid="mobile-nav-open"` |
| Case Manager | scopes | `[data-testid="case-queue-band-row"]` (268,82 316x32) | `cm.scopes` |
| Case Manager | queue row | first `[data-testid="case-queue-row"]` | `cm.queue-row` |
| Case Manager | header facts | `[data-testid="case-detail-meta"]` (625,124 779x24) | `cm.meta` |
| Case Manager | tabs | `main [role="tablist"]` (619,154) | `cm.tabs` |
| Case Manager | Take action | button "Take action" (1128,86); on phones the "More options" menu | `cm.take-action`, phone `cm.more` |
| Case Manager | Case facts | button "Case facts" (1332,86) | `cm.facts` |
| Case Manager | Ask AI | button "Ask AI about this case" (1252,86) | `cm.ask-ai` |
| Chat | composer | `[data-testid="composer-frame"]` | `chat.composer` |
| Chat | scope | "Scope: All sources, Auto" control in the composer | `chat.scope` |
| Chat | starters | first `[data-testid="starter-card"]` | `chat.starters` |
| Chat | categories | `[data-testid="category-pills"]` | `chat.categories` |
| Chat | history | `[data-testid="chat-history-rail"]` header | `chat.history` |
| Logs | query bar | `[data-testid="logs-query-bar"]` (264,166 1152x36) | `logs.query-bar` |
| Logs | sources | `[data-testid="logs-source-strip"]` | `logs.sources` |
| Logs | chart | `[data-testid="logs-volume"]` | `logs.chart` |
| Logs | fields | `[data-testid="logs-field-sidebar"]` heading "Fields" | `logs.fields` |
| Logs | event row | first `[data-testid="event-row"]` | `logs.event-row` |
| Sources | figures | `kpi-coverage-*` strip | `src.figures` |
| Sources | list | `[data-testid="sources-panel"]` header "Connected sources" | `src.list` |
| Sources | a source | first source name link | `src.source-link` |
| Sources | last test | `[data-testid^="source-last-test"]` | `src.last-test` |
| Sources | add | "Add source" (hidden in Demo and without `sources:manage`) | `src.add`, fallback `src.demo-note` (`sources-demo-fixed`) |
| Runbooks | figures | `kpi-published-runbooks` strip | `rb.figures` |
| Runbooks | trials | "Trials" panel heading | `rb.trials` |
| Runbooks | library | `[data-testid="runbooks-table-panel"]` heading | `rb.library` |
| Runbooks | gaps | `[data-testid="rules-without-runbook"]` heading (y 2244, below the fold) | `rb.gaps` |
| Runbooks | runs | `[data-testid="recent-runs"]` heading | `rb.runs` |
| Hunts | tabs | `main [role="tablist"]` (Reports, Leads, Schedule, Metrics) | `hunt.tabs` |
| Hunts | state | `[data-testid="hunt-state-chip"]` | `hunt.state` |
| Hunts | days | `[data-testid="hunt-day-list"]` | `hunt.days` |
| Hunts | summary | `[data-testid="hunt-report-summary"]` | `hunt.summary` |
| Hunts | lead | first `[data-testid="lead-card"]` | `hunt.lead` |
| Hunts | lead actions | first `[data-testid="lead-actions"]` | `hunt.lead-actions` |

---

## 7. Missing anchors, routes, lazy pages and phones

1. **Route.** A tour with a `page` navigates there through the router (`navigate(page,
   opts)`), so navigation blockers (unsaved drafts, `useNavigationBlocker`) apply. If a
   blocker keeps the person on the page, the step waits with one line: "Finish or discard your
   changes to continue the tour."
2. **Lazy chunk.** While the page chunk and its data load, the step card shows the shared
   `LoadingGlyph` with "Opening Case Manager" (the one loading grammar of
   `@/design-system/loading`); the host warms the next step's page chunk through the registry
   loader as soon as a tour starts.
3. **Anchor wait.** Resolve the anchor; if absent or not visible (zero box, inside `[inert]`,
   `aria-hidden`, `visibility: hidden`, or under another open dialog), watch `#socMain` with a
   MutationObserver for up to 4 s.
4. **Fallbacks.** Then the `fallbackAnchor`; then, for an `optional` step, skip in the
   direction of travel; for a required step, show it centred with no ring and one muted line:
   "This part is not on screen right now." Never block, never loop.
5. **Scroll.** If the anchor is not fully in view, `scrollIntoView({ block: 'center' })`,
   `behavior: 'auto'` under reduced motion; nested scroll panes (the Case Manager queue) are
   handled by the browser. Only then is the card placed.
6. **Anchor lost mid-step.** If the person navigates away from the tour's page, the tour
   pauses (no marker written), remembers the step in `sessionStorage`
   (`soc.tour.progress:<user>`), and every entry point reads "Resume" for the rest of the
   session. A Demo reset or data refresh that removes the anchor re-runs the wait once.
7. **Data-dependent steps.** A step with `when.data: 'cases'` uses its `empty` copy variant on
   an installation with no cases ("When cases arrive, each one appears here as a row").
8. **Phones.** Per-step `phoneAnchor`: rail steps collapse into one step on the menu button;
   the Case Manager queue and the open case are separate screens on phones
   (`phone-case-manager.png`, `phone-case-open.png`): the header meta strip is shortened, Take
   action becomes Close plus the "More options" menu, and Case facts is the panel button. The
   card is the bottom sheet (`mock-phone-sheet.png`).
9. **Folded rail.** If the desktop rail is collapsed (Ctrl+B), nav anchors still resolve to the
   icon rail; nothing is expanded on the person's behalf.

---

## 8. Tours and step content

Copy is British English, sentence case, plain text, no figures that go stale, no dashes. "You"
is the reader. Buttons: Next, Back, Done; the first step has "Not now" instead of Back; every
step has a close button labelled "Close the tour". The eyebrow reads "<Tour> · 2 of 5".

### T1 "Get to know the Console" (`console`, about 1 minute, any page, no grant)

| # | Anchor | Title | Body |
|---|---|---|---|
| 1 | none (centred) | Welcome to Agentic SOC | The AI agent investigates each case and recommends a verdict. Code decides what closes on its own, against your organisation's auto-close policy. You review what needs a person. This tour shows where each of those happens. |
| 2 | rail (phone: menu button) | Everything is in the navigation | Pages are grouped by job: Triage for daily work, Intelligence for knowledge and runbooks, Analytics for figures, Platform for sources and settings. Ctrl+B folds the rail. |
| 3 | `nav-case_manager` (needs `cases:read`) | Your queue lives in Case Manager | Open a case to see what the agent found, the evidence and what to do next. The "Triage a case" tour walks through it. |
| 4 | `top-bar-search` | Jump anywhere | Search, or press Ctrl+K, to open any page, setting, case or source. Type "tour" to find every tour. |
| 5 | `demo-indicator` (Demo only) | You are in Demo Mode | Everything here is sample data and costs nothing. Nothing reaches your real sources. Leave from this chip. |
| 6 | `nav-docs` | Help is always here | Guides for this version live in the Help Center, and so do the tours. You can also ask the assistant in Chat how something works. |

Last step buttons: Done, and "Next tour: Triage a case" when the viewer can open Case Manager.

### T2 "Triage a case" (`case-manager`, about 2 minutes, page `case_manager`, `cases:read`)

| # | Anchor | Title | Body |
|---|---|---|---|
| 1 | `cm.scopes` | Your queue | Active holds open cases that need work and Mine holds yours. Event activity holds event clusters that no signal sent to an investigation. Review holds automatic closes picked for a second look. |
| 2 | `cm.queue-row` (advances when a case is open; empty variant) | Open a case | Each row shows severity, risk, status and the case number. Select one to open it beside the queue. |
| 3 | `cm.meta` | What the agent found | The verdict and its confidence come from the AI investigation. The risk score is worked out by code from the case's inputs. Select any figure to see how it was calculated. |
| 4 | `cm.tabs` | Six views of one case | Summary first, then Evidence, the AI investigation, Response (the runbook), Activity and Chat. Alt+1 to Alt+6 switch between them. |
| 5 | `cm.take-action` (phone `cm.more`; `noGrant` variant without `cases:write`) | Act on the case | Acknowledge, assign, escalate or close from here. Whether a case closes on its own is decided by code against your auto-close policy, never by the AI's wording. |
| 6 | `cm.facts` (desktop) or `cm.ask-ai` | Facts and questions | Case facts opens the inspector beside the case (press ]). Ask AI opens a chat about this case; the assistant only reads, it never changes the case. |

`mock-queue-step-light.png` ([img/tour-mock-queue-step-light.png](img/tour-mock-queue-step-light.png)), `mock-queue-step-dark.png`, `mock-header-step-light.png` and
`mock-action-step-dark.png` show steps 1, 3 and 5.

### T3 "Ask the assistant" (`chat`, about 1 minute, page `chat`, no extra grant)

| # | Anchor | Title | Body |
|---|---|---|---|
| 1 | `chat.composer` | Ask in plain language | Ask about cases, logs, metrics or the Console itself. The assistant only reads: it never changes a case or a setting. Answers can be wrong, so check the evidence it cites. |
| 2 | `chat.scope` | Choose what it may read | Pick the sources a question may read. Auto lets the assistant choose. |
| 3 | `chat.starters` | Suggestions from your queue | These come from your own cases and change with them. Nothing is spent until you ask one. |
| 4 | `chat.categories` | Promptbooks | Ready-made questions for investigating, hunting, posture and reports. Learn the app answers questions about the Console from its guides. |
| 5 | `chat.history` | Your conversations | Newest first, visible only to you. A chat about a case stays on that case instead. |

### T4 "Search logs" (`logs`, about 1 minute, page `logs`, `sources:read`)

| # | Anchor | Title | Body |
|---|---|---|---|
| 1 | `logs.query-bar` | One query language | Write field:value conditions joined with and, or and not. The same query runs on every source you pick. Query syntax lists the operators. |
| 2 | `logs.sources` | Pick the sources | Each source shows how many records matched, or why it could not run the query. |
| 3 | `logs.chart` | Records over time | Split by level or by kind: alert, event or undeclared. Drag across the chart to narrow the time range. |
| 4 | `logs.fields` | Fields in the results | Each field with how often it appears. Select a value to add it to the query. |
| 5 | `logs.event-row` | Open an event | Select a row to see every field, the surrounding events and links to search further. |

`mock-logs-step-dark.png` shows step 1.

### T5 "Connect and test a source" (`sources`, about 1 minute, page `sources`, `sources:read`)

| # | Anchor | Title | Body |
|---|---|---|---|
| 1 | `src.figures` | Coverage at a glance | How many sources are connected, what arrived in the last 24 hours and which sources went quiet. |
| 2 | `src.list` | Your sources | Each source with its status, its last event and its volume. |
| 3 | `src.source-link` | A page for each source | Open a source for its overview, configuration, events, feeds, fields and its last test. |
| 4 | `src.last-test` | Test connection | When the source was last tested. A test checks the address, the key and what the source can read, and shows what it sees. |
| 5 | `src.add`, fallback `src.demo-note` | Add a source | Add source walks through the type, address, key and record roles step by step. Demo variant: "In Demo Mode these sources are managed for you, so Add source is hidden." |

### T6 "Runbooks" (`runbooks`, about 1 minute, page `runbooks`, `runbooks:read`)

| # | Anchor | Title | Body |
|---|---|---|---|
| 1 | `rb.figures` | Runbooks at work | Published runbooks, recent runs and how many finished. |
| 2 | `rb.trials` | Try before you publish | A version in trial runs beside the normal investigation on sampled cases, so you can compare before publishing it. |
| 3 | `rb.library` | The library | Every runbook with its state, from Draft through In review and In trial to Published, and the rules it applies to. |
| 4 | `rb.gaps` | Rules with no runbook | Rules that raised cases recently but match no published runbook. Each one is a gap worth covering. |
| 5 | `rb.runs` | Runs on cases | A runbook guides people and the investigator. It never closes a case on its own. |

`mock-runbooks-scrolled-light.png` shows step 4 after the scroll (and why the panel header,
not the 521px panel, should be the anchor).

### T7 "Hunts and the daily review" (`hunts`, about 1 minute, page `hunts`, `hunts:read`)

| # | Anchor | Title | Body |
|---|---|---|---|
| 1 | `hunt.tabs` | The daily event review | Reports, Leads, Schedule and Metrics of the review that reads your event logs each morning. |
| 2 | `hunt.state` | On or off | The review runs at 06:00 once someone with permission turns it on after a passing source test. It is off until then. |
| 3 | `hunt.days` | One report per day | Select a day to read what the review found. |
| 4 | `hunt.summary` | What it read | How many leads it found, what it read and any data problems. |
| 5 | `hunt.lead-actions` | Work a lead | Promote opens a case held for a person, Investigate starts an AI investigation and Mark benign suppresses it. Grading a lead improves the review. Demo variant: "In Demo Mode these reports are sample data and cannot be changed." |

---

## 9. Per-person state

All keys live in `UserPrefs.misc` (the existing `user_prefs` KV document; no new store, #12),
each with a normaliser in `backend/app/models.py` following the Round 14 and Round 16 pattern
(an invalid value is removed, never coerced; a bad value can never fail the whole bucket):

| Key | Type | Meaning | Written by | Audited |
|---|---|---|---|---|
| `tours_seen` | list of ids (`console.1`, `case-manager.1`; dismissed-intro grammar; de-duplicated; at most 30, newest kept) | Tours finished or closed; a closed tour is not offered again | The host on Done or close | Yes, add to `_AUDITED_MISC_KEYS` in `api/routes_prefs.py`: one row per tour per person, like `whats_new_seen` and `dismissed_intros` |
| `tours_offer` | string tour id or absent | The tour to offer automatically once | `whats_new.stamp_new_account` (the three create paths and the seed rule it already has) and the wizard's `onComplete` in `App.tsx`; cleared (patched to `null`, which the normaliser removes) when the offer is accepted or closed | No (a stamp, not a choice) |
| `tours_auto` | bool, absent means on | Personal switch "Offer tours to me" | Settings, Customization, beside "Show What's new after updates" | No (like `whats_new_auto`) |

- The version suffix (`.1`) lets a materially changed tour be offered again by bumping it.
- A failed save keeps a browser mirror (`soc.tours.seen:<user>`), the What's new pattern.
- In-progress step lives only in `sessionStorage` (resume within the session); it is never
  sent to the server.
- With sign-in off, every caller shares the `default` bucket: one offer per installation,
  the same rule What's new has.
- Factory reset already deletes the prefs; a user delete drops the bucket.
- `webui/src/lib/types.ts` mirrors the new keys; `check:types` keeps them in step.

---

## 10. "Take the tour" entry points

| Entry | Cost | Behaviour |
|---|---|---|
| Help Center page, a "Guided tours" panel above "Find guidance" | lazy page | Every tour the viewer can take (filtered by `pageOpenable` and grants), its length and state (Taken, Not taken, Resume); "Show tour offers" link to the personal switch. |
| Command palette, Actions | lazy | "Take a tour" lists the tours when the query matches tour, guide, help, onboarding, walkthrough or a tour title. |
| Page help tip footer ("About Logs", "About Sources", "About Runbooks", "About Hunts") | page chunk | "Take the tour of this page (1 min)", through `HelpTip`'s existing `footer`. |
| Case Manager | page chunk | Its counted empty pane and the queue's overflow menu: "Take the triage tour". |
| Chat | page chunk | The "Learn the app" category offers "Take the chat tour"; the Help Center tours page joins the app knowledge corpus so chat can answer "how do I take the tour" at $0. |
| What's new | lazy | The release that ships tours has a featured highlight with a new optional `tour` field (generator schema 1, additive); its action starts the Console tour. |
| Demo chip popover | entry (about 150 B) | "Take the tour with sample data". Optional if the entry budget is tight. |
| Account menu | entry (about 120 B) | Not recommended this round (budget); the Help Center footer item is always visible. |
| Deep link | entry (one-shot router key, about 60 B) | `#/<page>?tour=<id>`, a one-shot key like `newChat` and `ask` (never re-applied by Back or Forward); the Help Center articles in MkDocs link into the Console with it. |

---

## 11. Interplay

### 11.1 Sequencer (one push per session at most)

| Situation | What shows |
|---|---|
| New account, What's new already stamped seen, `tours_offer` set | The tour offer, 1.5 s after the shell paints |
| First administrator right after the wizard | The tour offer (the wizard stamps `tours_offer`); on a fresh install with no data, the offer adds one line for viewers with `settings:manage`: "Demo Mode fills the Console with sample cases, which makes the tour more useful", linking to Settings, Demo Mode (the tour never turns Demo Mode on itself) |
| Existing account after an update, What's new pending | What's new only; the release's highlight carries "Take the tour". No automatic tour offer this session or later (pull only) |
| `tours_offer` set and What's new pending in the same session | What's new first; the offer waits for the next session (`sessionStorage` flag `soc.onboarding.pushed`) |
| Deep link to one record (`opensRecord`) | Wait until a page that is not one record, as What's new does |
| Any dialog, sheet, select list or the palette open | Wait (`anotherDialogOpen()`), resume when closed |
| `tours_auto` false | No offer; every pull entry still works |

The offer is a small non-modal card (bottom right; bottom sheet on phones): "New here? Take a
one-minute tour" with Take the tour, Not now (offer again next session, at most twice) and Don't
show again (writes `tours_seen`). It does not take focus; it is a labelled region announced once
through the existing polite live region (`LiveAnnouncerRegions`), and it sits in the tab order
right after the top bar so a keyboard user reaches it early.

### 11.2 Sign-in, forced password change, MFA and re-authentication

The host mounts beside `WhatsNewGate`, after `Boot` renders the shell: the sign-in page, its
`change` mode (forced password change, also enforced server-side with `403
password_change_required`), mandated MFA enrolment, the Enter your code step and the wizard all
come before it, so no tour or offer can appear over them by construction. A step-up
`ReauthDialog` opening mid-tour is a dialog: the step hides and resumes after. A 401 mid-tour
returns to sign-in; the tour ends without writing anything and can be resumed in the session.

### 11.3 Demo Mode

Tours make no API call except the marker write, and the marker lives in the real personal
preferences, never a Demo store (the What's new rule). Steps adapt with `when.demo` and the
`demo` copy variants (Sources' hidden Add source, Runbooks' read-only library, Hunts' read-only
leads). The Demo chip step appears only in Demo. Cost: $0; no model call (#6).

### 11.4 Role-based access

A tour is listed and offered only if `pageOpenable(page, hasPermission)` (the registry's one
visibility authority, already used by What's new) and its `requires` grant hold. Each step's
`when.perm` drops a step the viewer could not use, or picks its `noGrant` variant (Take action
without `cases:write`). Grants are read from `useAuth().hasPermission`, so custom roles and the
RBAC switch are honoured. A test checks every step's grant against the registry entry of the
feature it points at.

### 11.5 Other shortcuts

Arrow keys move steps only while focus is inside the step, so the Case Manager shortcuts (Alt+1
to Alt+6, `[` and `]`), the Logs keyboard navigation and the palette keep working. The tour
never adds a global shortcut.

---

## 12. Accessibility specification

- **Semantics.** Step: `role="dialog"` (Radix), `aria-labelledby` the heading, `aria-describedby`
  the eyebrow and body; never `aria-modal` (APG). Spotlight and dots: `aria-hidden`. The "Step 2
  of 5" text is real text.
- **Focus.** A tour the person started: focus moves to the step heading (`tabindex="-1"`, the APG
  advice for prose content) on every step change, which also makes the screen reader announce the
  new step (no extra live region, to avoid double announcements). The automatic offer never
  steals focus (Chrome guidance). On Done, close or Esc: focus returns to the element that
  started the tour, or, if gone, to the anchor of the last step, or to `#socMain`
  (`useReturnFocus` pattern).
- **Keyboard.** Tab moves between the step's controls and on into the page (no trap: the page
  stays usable); Shift+Tab back; Esc ends the tour from anywhere inside the step; Left and Right
  move steps while focus is in the step; Enter activates the focused button. The highlighted
  control keeps its own focus ring.
- **Screen readers.** Copy makes sense on its own; no reliance on colour or position ("the
  button on the right"); anchors are named by their visible label.
- **Reduced motion.** No animated spotlight travel or card slide; instant scroll; the global
  `prefers-reduced-motion` block in `theme.css` and `usePrefersReducedMotion` cover the rest.
  The tour uses CSS only; the lazy `motion` package is not needed.
- **Forced colours.** Ring in `Highlight`, no dim, card borders in `CanvasText`.
- **Zoom and reflow.** At 200% and at 320 by 256 the card switches to the bottom sheet layout
  and scrolls inside; text spacing overrides do not clip (WCAG 1.4.4, 1.4.10, 1.4.12).
- **Not obscured.** Collision handling keeps the card off its anchor; on phones the anchor is
  scrolled above the sheet (WCAG 2.4.11).
- **Target size.** 24px minimum on desktop (WCAG 2.5.8), 44px on phones.
- **Contrast.** Card on `--popover` with `--popover-foreground`; buttons reuse the measured
  variants; the ring at least 3:1 against both themes (the design gate's contrast pairs gain one
  entry).

---

## 13. Analytics and audit

- **No product analytics.** The product has no telemetry pipeline and runs inside customers'
  networks; step-level tracking would be a new data flow with privacy cost and little decision
  value. Not this round.
- **Audit.** Only the outcome: a change of `tours_seen` goes through the existing audited
  personal-preferences write ("updated personal preferences: tours_seen"), one row per tour per
  person, consistent with `whats_new_seen` and `dismissed_intros`. Starting, stepping and the
  offer are not audited. This is a human preference write, not an agent action, so #2 does not
  require more.
- If adoption needs measuring later, a Team-activity-style count of `tours_seen` rows from the
  audit log is possible without new collection.

---

## 14. Entry bundle

AGENTS records the stamped entry at 318,063 B against a 318,986 B budget: about 923 B of
headroom, shared with every other Round 21 package.

- First paint carries only: the gate (budget 350 B; `WhatsNewGate` measured +359 B), the start
  store (about 120 B), the one-shot `tour` router key (about 60 B), and optionally the Demo chip
  item (about 150 B). Target total at most 450 B without the Demo item.
- Cheaper variant: fold the tour condition into `WhatsNewGate` as one `OnboardingGate` that lazy
  loads either host (saves about 150 to 200 B). Decide by measurement.
- Shell anchors reuse existing `data-testid` values (0 B).
- Everything else (host, runner, planner, anchors, presenter, the seven definitions and copy) is
  one lazy chunk, estimated 10 to 14 kB raw, loaded only on a start request, an offer, or the
  `tour` key.
- `bundle-first-paint.test.ts` gains a case: the tour modules are not on the first-paint graph
  except `start.ts` and the gate, and the gate reaches the host only through `import()`.

---

## 15. Non-negotiables check

| # | How the tour respects it |
|---|---|
| 1 | No log read; the tour reads nothing from sources. |
| 2 | The completion or dismissal marker is audited through the existing prefs path; no agent action is involved. |
| 3 | Copy states that code decides closes against the policy; the tour never acts on a case and never touches `decide()`. |
| 5 | Chat steps describe the one engine; no new chat entry point. |
| 6 | No model call; the chat "Learn the app" answer about tours uses the existing $0 knowledge path. |
| 7, 9 | No log value or case title in any tour text; all copy is static bundle text rendered as text nodes. |
| 10 | Sane default: one gentle offer for new accounts, switchable off. |
| 12 | Three keys in the existing `user_prefs` KV document; no new index, table or namespace. |
| Demo | Works at $0, adapts to Demo-hidden controls, writes no Demo store. |
| Deps | No new dependency; Radix Popover and tokens only. |

---

## 16. Tests

- **Pure (Vitest):** `plan.test.ts` (grants, Demo, layout, data, variants, optional skips, chained
  tour availability); `runner.test.ts` (every transition, pause and resume, end writes once);
  `anchors.test.ts` (wait, fallback, skip, centred, visibility rules, inert and hidden).
- **Component (Vitest, jsdom):** `TourHost.test.tsx`: offer does not take focus and is announced
  once; started tour focuses the heading; Next, Back, Esc, arrows only inside the step; focus
  returns to the starter, else the anchor, else `#socMain`; hides under another dialog; waits on
  a record deep link; What's new sequencing table; marker write and localStorage mirror on a failed
  save; reduced motion path.
- **Contract:** `tour-anchors.contract.test.ts` (section 6.1); copy guard (British spelling, the
  console grammar guard, the retired-word rule, no dashes); a test that every definition's `page` and
  grants match the registry.
- **Bundle:** the first-paint case in section 14, run with `REQUIRE_DIST_BUILD=1`.
- **Backend (pytest):** normalisers for the three keys (valid, invalid removed, caps, `null`
  clears `tours_offer`); `_AUDITED_MISC_KEYS` includes `tours_seen` (one row per change, none
  for a no-op resend); `stamp_new_account` stamps `tours_offer` on the three create paths and the
  seed rule; factory reset and user delete clear it.
- **Browser (Playwright in the seeded Demo, the Round 19 measure-script pattern):** each tour at
  1440 by 900 and 390 by 844, light and dark: axe reads 0 on every step; layout shift 0 caused by
  the tour; the reduced-motion check; anchors resolve; screenshots for the Help Center page and
  What's new entry.
- **Manual:** NVDA with Firefox and VoiceOver with Safari through one tour each (cannot run in the
  sandbox), noted as a known limitation if not done.

---

## 17. Documentation and records

- Help Center: a "Guided tours" article (analyst guide), linked from "Get started"; deep links
  into the Console with the `tour` key.
- `docs/development/ui-standard.md`: a "Guided tours" section (non-modal, step anatomy, anchor
  rule, copy rules, the one-offer rule) beside "Guided setup workflows".
- What's new: an entry with screenshots for the release (the Round 16 process rule), with the
  `tour` field on the featured highlight; `scripts/build_release_notes.py` learns the optional
  field.
- Console map and app knowledge regenerated (`npm run gen:console-map`,
  `scripts/build_app_knowledge.py`).
- CHANGELOG, Journal, AGENTS layout lines for `webui/src/soc/tours/**` and the misc keys.

---

## 18. Scope for this round

| Work item | Size | Notes |
|---|---|---|
| TOUR-1 Engine: runner, planner, anchor resolver, presenter (Popover and phone sheet), spotlight, keyboard and focus, reduced motion | L | `webui/src/soc/tours/**`, lazy chunk |
| TOUR-2 Gate, start store, one-shot `tour` router key, sequencer with What's new | M | `App.tsx`, `soc/tours/start.ts`, `TourGate.tsx` or `WhatsNewGate.tsx`, `router.tsx`; entry measured |
| TOUR-3 Per-person keys: normalisers, audit list, account stamp, wizard stamp, types, Settings switch | S | `backend/app/models.py`, `api/routes_prefs.py`, `whats_new.py`, `App.tsx`, `lib/types.ts`, `CustomizationSection.tsx` |
| TOUR-4 Tours T1 Console and T2 Triage a case, with anchors | M | Case Manager anchors, phone variants |
| TOUR-5 Tours T3 Chat and T4 Logs, with anchors | S | |
| TOUR-6 Tours T5 Sources, T6 Runbooks, T7 Hunts | M | Stretch for this round, else next |
| TOUR-7 Entry points: Help Center panel, palette actions, help tip footers, Case Manager and Chat entries, What's new `tour` field, Demo chip item | M | |
| TOUR-8 Tests, Playwright pass in the Demo, docs, What's new entry and screenshots, console map and knowledge | M | |

Recommended this round: TOUR-1 to TOUR-5, TOUR-7 and TOUR-8; TOUR-6 if the engine passes review
early. Build order: TOUR-3 and TOUR-1 in parallel, then TOUR-2, then the tours, then entries and
records. TOUR-2 and TOUR-7's Demo chip item touch entry files that other packages also touch
(`App.tsx`, `router.tsx`, `AppShell.tsx` area), so sequence them after the UI standardisation
package's shell changes.

---

## 19. Risks

1. **Entry budget contention.** About 923 B of headroom for the whole round; the gate must be
   measured early and may need the folded `OnboardingGate` variant or dropping the Demo chip item.
2. **Anchor drift.** UI changes silently break steps. Mitigated by the contract test, the
   centred fallback (never a broken tour), and the Playwright pass in the release screenshot run.
3. **Stale copy.** Tours describe behaviour that later changes. Version suffixes, the copy living
   next to the definitions, and a review checklist item in the ui-standard section.
4. **Screen reader variance.** Non-modal dialogs are announced differently across readers;
   focusing the heading is the most robust path, but manual NVDA and VoiceOver checks are needed.
5. **Phone coverage.** Some desktop steps have no phone equivalent; they are dropped, so phone
   tours are shorter. Acceptable.
6. **Empty installs.** On a fresh install pages have no data; the `empty` variants and the Demo
   Mode suggestion cover it.
7. **Push fatigue.** Limited to one offer for new accounts, at most two "Not now" repeats, never
   with What's new in the same session.

---

## 20. Questions for the user

1. Should existing accounts get one automatic tour offer after this update, or only reach tours
   through What's new, the Help Center and the palette (recommended)?
2. Scope: engine plus the Console, Triage, Chat and Logs tours this round, with Sources,
   Runbooks and Hunts as a stretch (recommended), or all seven required?
3. Record finishing or closing a tour as one audit row per tour per person (recommended,
   consistent with What's new and dismissed notices), or record nothing?
4. Spotlight style: a ring plus a light dim (recommended on desktop; ring only on phones and in
   forced colours) or a ring with no dim at all?

---

## 21. Screenshots (device scale 2)

| File | What it shows |
|---|---|
| `anchors-shell.png` | Shell anchors 1 to 9: rail, Case Manager, Workspace, search, Demo chip, bell, release badge, account menu, Help Center |
| `anchors-overview.png` | KPI strip, Noise reduction flow, Human vs AI, freshness |
| `anchors-case-manager.png` | Scopes, queue row, header meta strip, tabs, Take action, Case facts, Ask AI (light) |
| `anchors-chat.png` | Composer, starter card, categories, read-only line, history rail, Report |
| `anchors-logs.png` | Query bar, source strip, chart, field sidebar, event row |
| `anchors-sources.png` | Coverage figures, list, a source, last test, Demo note (Add source hidden in Demo) |
| `anchors-runbooks.png` | Figures, Trials, Library, Rules with no runbook and Recent runs (the last two below the fold) |
| `anchors-hunts.png` | Tabs, state chip, day list, report summary, lead card, lead actions |
| `anchors-phone-shell.png` | Phone top bar: menu, search, console controls |
| `phone-case-manager.png`, `phone-case-open.png` | Phone Case Manager: queue, then an open case with the shortened header |
| `mock-welcome-light.png`, `mock-welcome-dark.png` | The proposed first step, centred, on Console tokens |
| `mock-queue-step-light.png` ([img/tour-mock-queue-step-light.png](img/tour-mock-queue-step-light.png)), `mock-queue-step-dark.png` | Triage step 1 anchored under the scopes (the dark dim is too faint at 0.28) |
| `mock-header-step-light.png` | Triage step 3 anchored to the header meta strip |
| `mock-action-step-dark.png` | Triage step 5 beside Take action |
| `mock-logs-step-dark.png` | Logs step 1 under the query bar |
| `mock-runbooks-scrolled-light.png` | Runbooks step 4 after scrolling; shows why tall panels need a header anchor |
| `mock-phone-sheet.png` | A step as the phone bottom sheet |
| `palette-tour-query-today.png` | The palette today: "tour" finds nothing but chat search |
| `help-center-today.png` | The Help Center today, where the Guided tours panel would sit |

Demo state touched while taking these: several sign-ins as the seeded account (session and
sign-in audit rows); the What's new welcome closed with Escape on the first sign-in, which writes
`whats_new_seen` for that account; Case Manager opened its first case (the Summary's read-only
events read, coalesced `case.events_viewed` rows); one palette search for "tour" (read-only). The
light and dark looks were toggled client-side only; no preference was written.

---

## 22. Sources

- Nielsen Norman Group, "Onboarding Tutorials vs. Contextual Help": https://www.nngroup.com/articles/onboarding-tutorials/
- Chrome for Developers, "Creating persistent app tours": https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/persistent-app-tours
- W3C WAI-ARIA APG, Dialog (Modal) Pattern: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
- ezud, "Accessible onboarding and tutorials": https://ezud.com/accessible-onboarding-tutorials/
- Shepherd usage guide: https://docs.shepherdjs.dev/guides/usage/
- Driver.js configuration: https://driverjs.com/docs/configuration
- Driver.js package (MIT, size claims): https://npmjs.com/package/driver.js
- Reactour README: https://github.com/elrumordelaluz/reactour/blob/main/packages/tour/README.md
- Intro.js licence: https://introjs.com/docs/getting-started/license
- Microsoft Fluent Teaching popover: https://microsoft.github.io/coreai-design-system/components/TeachingPopover/
- Atlassian Onboarding (Spotlight), deprecated: https://atlassian.design/components/onboarding ; Spotlight: https://atlassian.design/components/spotlight
- Chameleon benchmark highlights: https://www.chameleon.io/blog/product-tour-benchmarks-highlights ; Benchmark report 2024: https://www.chameleon.io/benchmark-report-24
- UserGuiding onboarding statistics: https://www.userguiding.com/blog/user-onboarding-stats/
- Tor Browser onboarding keyboard and screen reader issue: https://gitlab.torproject.org/tpo/applications/tor-browser/-/issues/41290
- Docs that could not be fetched: the Reactour site's own domain did not resolve from this sandbox; its GitHub README was used instead.
