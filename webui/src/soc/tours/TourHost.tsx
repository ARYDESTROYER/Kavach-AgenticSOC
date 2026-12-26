/**
 * The guided tour host (Round 21 TOUR SPEC 5.6), the lazy chunk the entry gate loads for a
 * tour request or a stored offer. It never loads the release notes.
 *
 * It reads the request during render (the gate re-renders it on every change), plans the
 * tour for this viewer ({@link planTour}) and walks it with the pure runner
 * ({@link tourReducer}): for each step it applies the view rule (TOUR-D21, through the
 * router, so an unsaved-changes guard still asks), waits for the anchor (at most four
 * seconds, counted once the routed page has drawn; an optional step gives up after one and a
 * half seconds once nothing on the page is loading), reveals it, draws the ring and the step,
 * and moves focus to the step's heading on a start, Next and Back (TOUR-D20). A required step
 * shown as missing keeps looking, and is placed by its anchor as soon as one appears. A step
 * reached without a focus move (the person opened a case, a modal closed) is announced in a
 * polite live region. On a phone the sheet docks under the top bar when its target sits where
 * the sheet would. The step hides while a modal dialog is open
 * (TOUR-D22), pauses when the person leaves the tour's view (TOUR-D12) and, when finished,
 * records the tour in the person's preferences (TOUR-D4).
 *
 * With no request it decides the one-time offer (TOUR-D3). It makes no request of its own
 * except the preference read and writes: no model call, no log or source read (#1, #6, #7).
 * A case id it reads from the queue is validated and used only as a route option (#9).
 */
import * as React from 'react';
import { toast } from 'sonner';

import { useAuth } from '../auth';
import { isSafeCaseId } from '../case-result-route';
import { useDemo } from '../demo';
import { MOBILE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import { navCurrentLabel, navLabel } from '../nav';
import { opensRecord, wasPushed, markPushed, whatsNewSettled, WHATS_NEW_OPEN_DELAY_MS } from '../onboarding';
import { usePrefs } from '../prefs';
import { useRoute } from '../router';
import { WHATS_NEW_LATEST } from '../whats-new/WhatsNewGate';
import { getTourRequest, setTourRequest, subscribeTour, type TourRequest } from '../whats-new/OnboardingHosts';
import { findVisible, isVisible, laidOut, pageBusy, resolve, reveal, routeLoading, target } from './anchors';
import { onListView, tourAvailable, tourEntry, type TourCatalogEntry, type TourId } from './catalog';
import { openingLine, progressLine, TOUR_COPY } from './copy';
import { TOUR_DEFS } from './defs';
import { requestTour } from './entry';
import { writeMarker } from './marker';
import { modalDialogOpen } from './layers';
import { OFFER_TOAST_ID, showOfferToast } from './OfferToast';
import { cardMinTop, placeCard, sheetDock, spotlightBox, visiblePart, type Box } from './place';
import { copyFor, planFromOpenCase, planTour, type PlannedStep } from './plan';
import { IDLE, progressOf, tourReducer, type RunState } from './runner';
import { TOUR_STEP_ATTR } from './attr';
import { Spotlight } from './Spotlight';
import { clearProgress, readProgress, writeProgress } from './storage';
import { TourCard } from './TourCard';
import { SHEET_QUERY, TourSheet } from './TourSheet';
import type { StepCopy } from './types';

/** How often a modal dialog is looked for while a step prepares, shows or hides. */
const MODAL_POLL_MS = 500;
/** The opening line shows once the next step has been pending this long (L3). */
const OPENING_LINE_MS = 200;
/** A navigation the tour asked for that has not happened by then (a guard kept the page). */
const BLOCKED_AFTER_MS = 1_000;
/** How often the offer conditions are read again while nothing runs. */
const OFFER_POLL_MS = 1_000;
/** What's new pending this long after the host mounted: the offer waits for the next page load. */
const WHATS_NEW_GIVE_UP_MS = 10_000;
/** An optional step gives up this soon once no region of the page is loading. */
const OPTIONAL_SETTLED_MS = 1_500;
/** How often a step shown as missing looks for its anchor again. */
const RECOVER_POLL_MS = 500;

/*
 * A real unmount (sign-out, a 401 back to sign-in) clears the request so the next person
 * never inherits it; a remount in the same task (StrictMode) cancels the clear.
 */
let pendingClear: ReturnType<typeof setTimeout> | null = null;

interface Run {
  request: TourRequest;
  entry: TourCatalogEntry;
  /** The element that held focus when the first step opened (TOUR-D20). */
  focusHolder: HTMLElement | null;
  /** The first step has shown, so the focus holder is settled. */
  focusTaken: boolean;
  /** A navigation the tour asked for, not yet reached; with the time it was asked. */
  navPending: number | null;
  /** The tour opened a page or a case and the next step has not resolved yet: the card may say so. */
  opening: boolean;
  /** The tour opened a case itself (so the route change is not the person's). */
  ownCaseOpen: boolean;
  /** "Next tour" was chosen on the last step. */
  chain: boolean;
}

interface Shown {
  index: number;
  step: PlannedStep;
  copy: StepCopy;
  el: HTMLElement | null;
  centred: boolean;
  missing: boolean;
}

/** Parse a stored offer, `<tour>:<times left>` with 1 to 3 left. */
export function parseOffer(value: unknown): { id: TourId; left: number } | null {
  if (typeof value !== 'string') return null;
  const match = /^([a-z][a-z-]{1,23}):([1-3])$/.exec(value);
  if (!match) return null;
  const entry = tourEntry(match[1]);
  return entry ? { id: entry.id, left: Number(match[2]) } : null;
}

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

function rectBox(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

export default function TourHost(): React.ReactElement | null {
  // The gate re-renders the host on every request change; subscribing here as well keeps a
  // host rendered on its own (a test, a page) in step with the store.
  const request = React.useSyncExternalStore(subscribeTour, getTourRequest, getTourRequest);
  const { prefs, loaded, patchMisc } = usePrefs();
  const { username, hasPermission } = useAuth();
  const demo = useDemo().active;
  const route = useRoute();
  const phone = useMediaQuery(MOBILE_QUERY);
  const sheet = useMediaQuery(SHEET_QUERY);
  const [state, dispatch] = React.useReducer(tourReducer, IDLE);
  const [shown, setShown] = React.useState<Shown | null>(null);
  const shownRef = React.useRef<Shown | null>(null);
  shownRef.current = shown;
  const [slow, setSlow] = React.useState(false);
  const [geometry, setGeometry] = React.useState<{
    spot: Box | null;
    card: { top: number; left: number } | null;
    dock: 'bottom' | 'top';
  }>({
    spot: null,
    card: null,
    dock: 'bottom',
  });
  /** What the live region says: a step reached without a focus move, else nothing. */
  const [announcement, setAnnouncement] = React.useState('');
  const [tick, setTick] = React.useState(0);

  const runRef = React.useRef<Run | null>(null);
  const lastRequest = React.useRef<TourRequest | null>(null);
  const handled = React.useRef<RunState | null>(null);
  const resolvedEl = React.useRef<{ el: HTMLElement | null; via: 'anchor' | 'fallback' | 'none' }>({ el: null, via: 'none' });
  const headingRef = React.useRef<HTMLHeadingElement | null>(null);
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const pendingFocus = React.useRef(false);
  const mountedAt = React.useRef(Date.now());
  const offerShown = React.useRef(false);
  const idBase = React.useId().replace(/:/g, '');

  const stateRef = React.useRef(state);
  stateRef.current = state;
  const routeRef = React.useRef(route);
  routeRef.current = route;
  const ctxRef = React.useRef({ hasPermission, demo, phone, sheet, username, loaded, prefs, patchMisc });
  ctxRef.current = { hasPermission, demo, phone, sheet, username, loaded, prefs, patchMisc };

  // ---- Mount and unmount ------------------------------------------------------------
  React.useEffect(() => {
    if (pendingClear) {
      clearTimeout(pendingClear);
      pendingClear = null;
    }
    return () => {
      pendingClear = setTimeout(() => {
        pendingClear = null;
        setTourRequest(null);
        // Signed out (the shell is gone): an offer left on screen goes with it.
        if (!document.getElementById('socMain')) toast.dismiss(OFFER_TOAST_ID);
      }, 0);
    };
  }, []);

  // ---- Is the route on the tour's view? -----------------------------------------------
  const onTourView = React.useCallback((entry: TourCatalogEntry, page = routeRef.current.page, opts = routeRef.current.opts) => {
    if (!entry.page) return true;
    if (page !== entry.page) return false;
    return entry.view === 'list' ? onListView(entry.page, opts) : true;
  }, []);

  /** Apply the view rule before a step of a tour with a page (TOUR-D21). */
  const applyViewRule = React.useCallback(
    (run: Run) => {
      const { entry } = run;
      if (!entry.page || onTourView(entry)) return;
      run.navPending = Date.now();
      run.opening = true;
      routeRef.current.navigate(entry.page);
    },
    [onTourView],
  );

  // ---- A new request starts a run ---------------------------------------------------
  React.useEffect(() => {
    if (!request) {
      lastRequest.current = null;
      const s = stateRef.current;
      if (runRef.current && (s.status === 'preparing' || s.status === 'showing' || s.status === 'hidden')) {
        dispatch({ type: 'CLOSE' });
      }
      return;
    }
    if (request === lastRequest.current) return;
    lastRequest.current = request;
    const { hasPermission: has, demo: inDemo, phone: onPhone, username: user } = ctxRef.current;
    // A request that cannot start (an unknown or unavailable tour, or no steps for this
    // viewer) ends a running tour as closed, so its focus returns and its progress goes.
    const refuse = () => {
      const s = stateRef.current;
      if (runRef.current && (s.status === 'preparing' || s.status === 'showing' || s.status === 'hidden')) {
        dispatch({ type: 'CLOSE' });
      } else {
        runRef.current = null;
      }
      setTourRequest(null);
    };
    const entry = tourEntry(request.id);
    if (!entry || !tourAvailable(entry, has)) return refuse();
    let plan = planTour(TOUR_DEFS[entry.id], entry, { has, demo: inDemo, phone: onPhone });
    if (plan.length === 0) return refuse();
    // Started on its page with a case already open: when the queue is not on screen beside
    // the case (below the side-by-side width, or folded), the tour starts at the case.
    const openCase = (routeRef.current.opts as { caseId?: unknown } | undefined)?.caseId;
    if (entry.page && onTourView(entry) && typeof openCase === 'string' && isSafeCaseId(openCase)) {
      plan = planFromOpenCase(plan, (id) => laidOut(id, onPhone));
    }
    let at = 0;
    if (request.resume) {
      const progress = readProgress(user);
      if (progress && progress.id === entry.id && progress.version === entry.version) {
        const index = plan.findIndex((step) => step.id === progress.step);
        if (index >= 0) at = index;
      }
    }
    runRef.current = {
      request,
      entry,
      focusHolder: null,
      focusTaken: false,
      navPending: null,
      opening: false,
      ownCaseOpen: false,
      chain: false,
    };
    handled.current = null;
    // A tour that starts makes a pending offer moot: its toast goes (the stamp is unchanged).
    toast.dismiss(OFFER_TOAST_ID);
    setShown(null);
    setGeometry({ spot: null, card: null, dock: 'bottom' });
    setAnnouncement('');
    applyViewRule(runRef.current);
    dispatch({ type: 'START', plan, at });
  }, [request, applyViewRule, onTourView]);

  // ---- Preparing: wait for the view, then the anchor --------------------------------
  React.useEffect(() => {
    if (state.status !== 'preparing') {
      setSlow(false);
      return undefined;
    }
    const run = runRef.current;
    if (!run) return undefined;
    const step = state.plan[state.index];
    const slowTimer = window.setTimeout(() => setSlow(true), OPENING_LINE_MS);
    const controller = new AbortController();
    let cancelled = false;
    let poll: number | null = null;

    // A step shown as missing before a modal dialog opened looks once more, without the
    // four second wait, so its buttons are not held again after every dialog.
    const before = shownRef.current;
    const quick = state.travel === 'resume' && before !== null && before.step === step && before.missing;
    const startResolve = () => {
      // The wait starts once the routed page has drawn; an optional step stops waiting soon
      // after the page has settled, so a part the page will not draw holds nothing up.
      const base = { signal: controller.signal, phone: ctxRef.current.phone, hold: routeLoading };
      void resolve(
        { anchor: step.anchor, fallbacks: step.fallbacks },
        quick
          ? { ...base, timeoutMs: 0, fallbackDelayMs: 0 }
          : step.optional
            ? { ...base, settledTimeoutMs: OPTIONAL_SETTLED_MS, busy: pageBusy }
            : base,
      ).then(
        (result) => {
          if (cancelled || ('aborted' in result && result.aborted)) return;
          run.opening = false;
          if (result.via === 'none') {
            resolvedEl.current = { el: null, via: 'none' };
          } else {
            // In the sheet layout the target is revealed above the sheet (WCAG 2.4.11). The
            // region revealed is the anchor's (a panel with its body), not only its title row.
            const sheetHeight = ctxRef.current.sheet ? Math.round(window.innerHeight * 0.45) : 0;
            reveal(result.region, { sheetHeight });
            resolvedEl.current = { el: result.el, via: result.via };
          }
          dispatch({ type: 'RESOLVED', via: result.via });
        },
      );
    };

    if (step && run.entry.page && !onTourView(run.entry)) {
      // The step's page is not on screen: apply the view rule (again, after a resume).
      if (run.navPending === null) applyViewRule(run);
    } else if (run.navPending !== null) {
      // The navigation landed before this run began preparing (the router committed it
      // first): it is no longer pending, so a later page change reads as the person's.
      run.navPending = null;
    }
    if (run.navPending !== null) {
      poll = window.setInterval(() => {
        if (cancelled) return;
        if (onTourView(run.entry)) {
          run.navPending = null;
          if (poll !== null) window.clearInterval(poll);
          poll = null;
          startResolve();
          return;
        }
        if (!modalDialogOpen() && Date.now() - (run.navPending ?? 0) >= BLOCKED_AFTER_MS) {
          if (poll !== null) window.clearInterval(poll);
          poll = null;
          dispatch({ type: 'BLOCKED' });
        }
      }, 100);
    } else {
      startResolve();
    }
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(slowTimer);
      if (poll !== null) window.clearInterval(poll);
    };
  }, [state, onTourView, applyViewRule]);

  // ---- Showing: record the step, its progress and where focus goes -------------------
  React.useEffect(() => {
    if (state.status !== 'showing') return;
    const run = runRef.current;
    if (!run) return;
    const step = state.plan[state.index];
    const { el, via } = resolvedEl.current;
    if (!run.focusTaken) {
      // TOUR-D20: the element that held focus when the first step opened (a help tip or a
      // menu has handed focus back to its trigger by now).
      run.focusTaken = true;
      const active = document.activeElement;
      run.focusHolder =
        active instanceof HTMLElement && active !== document.body && !active.closest(`[${TOUR_STEP_ATTR}]`) ? active : null;
    }
    const copy = copyFor(step, via);
    setShown({
      index: state.index,
      step,
      copy,
      el: state.centred ? null : el,
      centred: state.centred,
      missing: state.missing,
    });
    writeProgress(ctxRef.current.username, { id: run.entry.id, version: run.entry.version, step: step.id });
    pendingFocus.current = state.travel === 'forward' || state.travel === 'back';
    // No focus move tells a screen reader the tour moved on: the live region does.
    if (state.travel === 'quiet' || state.travel === 'resume') {
      setAnnouncement(`${progressLine(run.entry.title, state.index + 1, state.plan.length)}. ${copy.title}`);
    } else if (state.travel !== 'recover') {
      setAnnouncement('');
    }
  }, [state]);

  // ---- A step shown as missing keeps looking for its anchor ------------------------------
  // A slow page can draw it after the wait ended: the step is then placed by it (the card
  // moves with a transform, so this is no layout shift, and focus stays where it was).
  const missingStep = shown?.missing ? shown.step : null;
  React.useEffect(() => {
    if (state.status !== 'showing' || !missingStep || (!missingStep.anchor && missingStep.fallbacks.length === 0)) return undefined;
    const step = missingStep;
    const timer = window.setInterval(() => {
      const onPhone = ctxRef.current.phone;
      let found = step.anchor ? findVisible(step.anchor, onPhone) : null;
      let via: 'anchor' | 'fallback' = 'anchor';
      for (const id of found ? [] : step.fallbacks) {
        found = findVisible(id, onPhone);
        if (found) {
          via = 'fallback';
          break;
        }
      }
      if (!found) return;
      window.clearInterval(timer);
      const sheetHeight = ctxRef.current.sheet ? Math.round(window.innerHeight * 0.45) : 0;
      reveal(found, { sheetHeight });
      const el = target(found);
      if (stateRef.current.status === 'showing' && stateRef.current.missing) {
        resolvedEl.current = { el, via };
        dispatch({ type: 'RECOVERED', via });
      } else {
        // An anchor lost while its step showed: the run is not missing, only the step's place.
        setShown((prev) => (prev && prev.step === step ? { ...prev, el, centred: false, missing: false, copy: copyFor(step, via) } : prev));
      }
    }, RECOVER_POLL_MS);
    return () => window.clearInterval(timer);
  }, [state.status, missingStep]);

  // ---- Hide under a modal dialog, show again when it closes (TOUR-D22) ---------------
  React.useEffect(() => {
    if (state.status !== 'preparing' && state.status !== 'showing' && state.status !== 'hidden') return undefined;
    const check = () => {
      const open = modalDialogOpen();
      const s = stateRef.current.status;
      if (open && (s === 'preparing' || s === 'showing')) dispatch({ type: 'DIALOG_OPENED' });
      else if (!open && s === 'hidden') dispatch({ type: 'DIALOG_CLOSED' });
    };
    const timer = window.setInterval(check, MODAL_POLL_MS);
    return () => window.clearInterval(timer);
  }, [state.status]);

  // ---- The route: our own navigation, a pause, a case the person opened ----------------
  const caseId = (route.opts as { caseId?: string } | undefined)?.caseId;
  const previousCase = React.useRef(caseId);
  React.useEffect(() => {
    const run = runRef.current;
    const s = stateRef.current;
    const hadCase = previousCase.current;
    previousCase.current = caseId;
    if (!run || (s.status !== 'preparing' && s.status !== 'showing' && s.status !== 'hidden')) return;
    if (run.entry.page) {
      const onView = onTourView(run.entry, route.page, route.opts);
      if (run.navPending !== null) {
        if (onView) run.navPending = null;
        return;
      }
      if (!onView) {
        dispatch({ type: 'ROUTE_LEFT' });
        return;
      }
    }
    if (caseId && caseId !== hadCase) {
      if (run.ownCaseOpen) {
        run.ownCaseOpen = false;
        return;
      }
      if (s.status === 'showing' && s.plan[s.index]?.opensCase) dispatch({ type: 'CASE_OPENED' });
    }
  }, [route.page, route.opts, caseId, onTourView]);

  // ---- The end of a run, and a pause ----------------------------------------------------
  React.useEffect(() => {
    if (state.status !== 'ended' && state.status !== 'paused') return;
    if (handled.current === state) return;
    handled.current = state;
    const run = runRef.current;
    if (!run) return;
    const { username: user, loaded: wasLoaded, prefs: current, patchMisc: patch } = ctxRef.current;
    setShown(null);
    setGeometry({ spot: null, card: null, dock: 'bottom' });
    setAnnouncement('');
    if (state.status === 'paused') {
      const step = state.plan[state.index];
      const kept = readProgress(user);
      // Keep the last step this tour showed; replace another tour's (or no) progress, so
      // Resume is offered for the tour that paused.
      if (step && (!kept || kept.id !== run.entry.id || kept.version !== run.entry.version)) {
        writeProgress(user, { id: run.entry.id, version: run.entry.version, step: step.id });
      }
      runRef.current = null;
      setTourRequest(null);
      toast.message(TOUR_COPY.paused, { description: TOUR_COPY.pausedHint });
      return;
    }
    clearProgress(user);
    if (state.outcome === 'done') {
      void writeMarker({
        id: run.entry.id,
        version: run.entry.version,
        username: user,
        loaded: wasLoaded,
        sessionSeen: current.misc?.tours_seen,
        patchMisc: patch,
      });
      const next = run.chain ? nextTourOf(run.entry, ctxRef.current.hasPermission) : null;
      if (next) {
        runRef.current = null;
        requestTour(next, { invoker: run.request.invoker });
        return;
      }
    } else if (state.outcome === 'blocked') {
      toast.message(TOUR_COPY.blocked, { description: TOUR_COPY.blockedHint });
    }
    // Focus returns to the control that asked, else where it was when the tour began,
    // else the main region.
    const back =
      (run.request.invoker?.isConnected ? run.request.invoker : null) ??
      (run.focusHolder?.isConnected ? run.focusHolder : null) ??
      document.getElementById('socMain');
    back?.focus({ preventScroll: true });
    runRef.current = null;
    if (getTourRequest() === run.request) setTourRequest(null);
  }, [state]);

  // ---- Geometry: the ring and the card follow the target --------------------------------
  const visible = state.status === 'showing' || (state.status === 'preparing' && shown !== null);
  const targetEl = visible ? shown?.el ?? null : null;
  React.useEffect(() => {
    if (!visible) return undefined;
    let frame: number | null = null;
    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        setTick((n) => n + 1);
      });
    };
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(schedule);
      if (targetEl) observer.observe(targetEl);
      if (cardRef.current) observer.observe(cardRef.current);
    }
    // A target can move without resizing (the navigation folding with a transform, content
    // loading above it): one rect read a frame, a re-place only when the box changed.
    let watch: number | null = null;
    let last: Box | null = targetEl ? rectBox(targetEl) : null;
    const follow = () => {
      watch = window.requestAnimationFrame(follow);
      if (!targetEl) return;
      const box = rectBox(targetEl);
      if (!sameBox(last, box)) {
        last = box;
        schedule();
      }
    };
    if (targetEl) watch = window.requestAnimationFrame(follow);
    return () => {
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, { capture: true });
      observer?.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
      if (watch !== null) window.cancelAnimationFrame(watch);
    };
  }, [visible, targetEl]);

  // An anchor that disappears while its step shows is looked for once more (TOUR SPEC 5.6.1).
  const lostRef = React.useRef<PlannedStep | null>(null);
  React.useEffect(() => {
    if (state.status !== 'showing' || !shown?.el || isVisible(shown.el)) return undefined;
    const step = shown.step;
    if (lostRef.current === step) return undefined;
    lostRef.current = step;
    const controller = new AbortController();
    void resolve({ anchor: step.anchor, fallbacks: step.fallbacks }, { signal: controller.signal, phone }).then((result) => {
      if ('aborted' in result && result.aborted) return;
      setShown((prev) =>
        prev && prev.step === step
          ? result.via === 'none'
            ? { ...prev, el: null, centred: true, missing: true }
            : { ...prev, el: result.el }
          : prev,
      );
    });
    return () => controller.abort();
  }, [state.status, shown, phone, tick]);

  React.useLayoutEffect(() => {
    if (!visible || !shown) return;
    const view = viewport();
    const raw = shown.el ? visiblePart(rectBox(shown.el), view) : null;
    const spot = raw && shown.el ? spotlightBox(rectBox(shown.el), view) : null;
    let card: { top: number; left: number } | null = null;
    let dock: 'bottom' | 'top' = 'bottom';
    if (!sheet && cardRef.current) {
      const size = { width: cardRef.current.offsetWidth, height: cardRef.current.offsetHeight };
      const main = document.getElementById('socMain');
      const centre = main ? visiblePart(rectBox(main), view) : null;
      // Clear of the top bar for a target below it (WCAG 2.4.11).
      const placed = placeCard(raw, size, view, shown.step.side, centre, cardMinTop(raw));
      card = { top: Math.round(placed.top), left: Math.round(placed.left) };
    } else if (sheet && cardRef.current) {
      // The sheet never covers what it points at: under the top bar when the target is low.
      dock = sheetDock(raw, cardRef.current.offsetHeight, view);
    }
    setGeometry((prev) =>
      sameBox(prev.spot, spot) && prev.card?.top === card?.top && prev.card?.left === card?.left && prev.dock === dock
        ? prev
        : { spot, card, dock },
    );
  }, [visible, shown, tick, sheet]);

  React.useEffect(() => {
    if (!pendingFocus.current || state.status !== 'showing') return;
    // Only once the card shows this step's heading, and is placed (a card measured in a
    // hidden frame cannot take focus).
    if (!shown || shown.step !== state.plan[state.index]) return;
    if (!sheet && !geometry.card) return;
    pendingFocus.current = false;
    headingRef.current?.focus({ preventScroll: true });
  }, [state, shown, geometry.card, sheet]);

  // ---- The one-time offer (TOUR-D3) ---------------------------------------------------
  React.useEffect(() => {
    if (request || offerShown.current) return undefined;
    const evaluate = () => {
      if (offerShown.current || getTourRequest()) return;
      const { loaded: ready, prefs: current, username: user, hasPermission: has, patchMisc: patch } = ctxRef.current;
      if (!ready) return;
      const misc = (current.misc ?? {}) as Record<string, unknown>;
      const offer = parseOffer(misc.tours_offer);
      if (!offer || misc.tours_auto === false) return;
      if (!tourAvailable(offer.id, has) || !TOUR_DEFS[offer.id]) return;
      const gateMountsWhatsNew = misc.whats_new_auto !== false && misc.whats_new_seen !== WHATS_NEW_LATEST;
      const elapsed = Date.now() - mountedAt.current;
      if (gateMountsWhatsNew && whatsNewSettled() !== 'nothing') {
        if (whatsNewSettled() === null && elapsed >= WHATS_NEW_GIVE_UP_MS) offerShown.current = true;
        return;
      }
      if (wasPushed(user)) return;
      const r = routeRef.current;
      if (r.page === 'chat' || opensRecord(r.opts as Record<string, unknown> | undefined) || modalDialogOpen()) return;
      if (elapsed < WHATS_NEW_OPEN_DELAY_MS) return;
      offerShown.current = true;
      markPushed(user);
      void patch({ tours_offer: offer.left > 1 ? `${offer.id}:${offer.left - 1}` : null });
      showOfferToast(offer.id, patch);
    };
    evaluate();
    const timer = window.setInterval(evaluate, OFFER_POLL_MS);
    return () => window.clearInterval(timer);
  }, [request, loaded, prefs, route.page, route.opts]);

  // ---- Render -----------------------------------------------------------------------
  // The live region stays mounted while the host is, so what it says is announced.
  const live = (
    <div role="status" aria-live="polite" className="sr-only" data-tour-announce="">
      {announcement}
    </div>
  );
  if (!visible || !shown || !runRef.current) return live;
  const run = runRef.current;
  const progress = progressOf(state);
  const busy = state.status === 'preparing';
  const n = busy ? shown.index + 1 : progress?.n ?? 1;
  const total = progress?.total ?? 1;
  const page = run.entry.page ?? route.page;
  const nextTitle = n >= total ? nextTourTitle(run.entry, hasPermission) : null;
  const onNext = () => {
    const s = stateRef.current;
    if (s.status !== 'showing') return;
    const step = s.plan[s.index];
    if (step?.opensCase) {
      const open = (routeRef.current.opts as { caseId?: string } | undefined)?.caseId;
      if (open) return dispatch({ type: 'NEXT', caseOpen: true });
      if (s.via === 'anchor') {
        const row = findVisible('cm.queue-row', ctxRef.current.phone);
        const id = row?.getAttribute('data-case-id') ?? '';
        if (id && isSafeCaseId(id)) {
          run.ownCaseOpen = true;
          run.opening = true;
          routeRef.current.navigate('case_manager', { caseId: id });
          return dispatch({ type: 'NEXT', caseOpen: true });
        }
      }
      return dispatch({ type: 'NEXT', caseOpen: false });
    }
    dispatch({ type: 'NEXT' });
  };
  const common = {
    idBase: `tour-${idBase}`,
    tourTitle: run.entry.title,
    n,
    total,
    copy: shown.copy,
    missing: shown.missing,
    // Only while a page or a case the tour opened is on its way; a wait on this page shows
    // no line (nothing is opening), its buttons stay aria-disabled.
    opening: busy && slow && run.opening ? openingLine(navCurrentLabel(page) ?? navLabel(page)) : null,
    busy,
    nextTour: nextTitle,
    headingRef,
    onNext,
    onBack: () => dispatch({ type: 'BACK' }),
    onClose: () => dispatch({ type: 'CLOSE' }),
    onNextTour: () => {
      run.chain = true;
      dispatch({ type: 'NEXT' });
    },
  };
  return (
    <>
      {live}
      {geometry.spot && !shown.centred ? <Spotlight box={geometry.spot} dim={!sheet} /> : null}
      {/* One element per step (keyed by its id): a step whose anchor took a while swaps in as a
          new element, never as the old one resized or moved, so it causes no layout shift. */}
      {sheet ? (
        <TourSheet key={shown.step.id} {...common} sheetRef={cardRef} dock={geometry.dock} />
      ) : (
        <TourCard key={shown.step.id} {...common} cardRef={cardRef} position={geometry.card} />
      )}
    </>
  );
}

function sameBox(a: Box | null, b: Box | null): boolean {
  if (!a || !b) return a === b;
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}

/** The catalogue's next tour when this viewer can take it (and it has steps). */
function nextTourOf(entry: TourCatalogEntry, has: (resource: string, action: string) => boolean): TourId | null {
  const next = entry.next ? tourEntry(entry.next) : undefined;
  if (!next || !tourAvailable(next, has) || !TOUR_DEFS[next.id]) return null;
  return next.id;
}

function nextTourTitle(entry: TourCatalogEntry, has: (resource: string, action: string) => boolean): string | null {
  const id = nextTourOf(entry, has);
  return id ? tourEntry(id)?.title ?? null : null;
}
