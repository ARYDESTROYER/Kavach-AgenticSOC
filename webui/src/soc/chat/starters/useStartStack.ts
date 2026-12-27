/**
 * useStartStack: the start stack's state, lifted out of the view (Round 20 CHATUI 5.1
 * item 6) so ONE controller, owned by ChatWorkspace, drives two views wherever they sit:
 * `StartHead` (the mark, the greeting `h3`, the catch-up or capability line) and
 * `StartBody` (the card grid, the Retry row, the category pills). In the docked start both
 * render inside one section labelled by the greeting; in the hero they are siblings of the
 * composer's dock, the head above it and the body below it. Every rule of the Round 13
 * start stack is kept here, unchanged (SPEC-chat §3.9 to §3.11, §5.2, §5.6):
 *
 *  - the applied result and its slots (`starterSlots`): a hidden card's own slot takes the
 *    next ranked card, every other card keeps its slot and DOM node, Undo puts it back;
 *  - the card count and columns from the BODY's measured width (`startGrid`): one column
 *    of three below 560px, two by two from 560px (the four-column row is gone, Round 20
 *    3.3); the hero is always two by two;
 *  - the skeleton timer (the stack waits unseen for up to 600ms, then shows skeletons at
 *    the cards' height; from two columns every card and skeleton is one fixed height, so
 *    the grid's box is reserved exactly from the first frame, D8 (c));
 *  - the roving focus index and the focus hand-offs after Hide, Undo and Retry;
 *  - the hides with their Undo history and toast ids, the dismissals waiting to post (only
 *    when a toast closes without Undo), posted when the start screen goes away;
 *  - the hold while the pointer or focus is in the grid (a fresh result never reorders
 *    under the analyst), and the never-shorter floor within one result;
 *  - the visible catch-up line with the clauses of hidden cards removed;
 *  - the `viewed` keys reported to the host.
 *
 * Ctrl+Z (⌘Z) undoes the last hide when it is pressed on the HEAD or the BODY node only,
 * never on the composer's dock or an ancestor of it, so Ctrl+Z in the composer undoes
 * text and never a hide (5.1 item 7). Nothing here is a live region.
 */
import * as React from 'react';
import { toast } from 'sonner';

import type { ChatCatchUp, ChatContextInfo, ChatStarter, ChatStartersInfo } from '@/lib/types';
import { getPromptbook, subscribePromptbook } from '../composer/promptbook-store';
import { nonLatinCharacter } from '../shortcuts/useChatShortcuts';
import { useGreetingName } from './greeting';
import {
  commitStarterDismissal,
  hideStarterLocally,
  pendingStarterDismissal,
  rememberStarterCardHeights,
  restoreStarterLocally,
  starterCardHeights,
  useHiddenStarters,
  type ChatStartersController,
  type HiddenStarters,
} from './useChatStarters';

/** §5.5 toast after Hide. */
export const HIDDEN_FOR_A_DAY = 'Hidden for a day';
/**
 * How long the "Hidden for a day" toast offers Undo (sonner's default is 4 s; the
 * console's other action toasts stay 8 to 9 s). Shorter than the dismissal fallback.
 */
export const HIDE_TOAST_MS = 10_000;
/**
 * Where the toast opens: the console's toaster sits bottom right, on top of the docked
 * composer directly under the start stack, so this one opens at the top centre (and
 * {@link hideToastStyle} places it over the conversation lane, below the header and the
 * thread toolbar).
 */
export const HIDE_TOAST_POSITION = 'top-center';
/**
 * Room between the top of the conversation lane (the bottom edge of the thread toolbar)
 * and the hide toast. A toast also takes pointer and touch input from a 15 px strip above
 * its top edge (sonner's hover gap: `--gap`, 14 px, plus 1 px); 20 px keeps that strip
 * 5 px clear of the toolbar while leaving the most room above the start stack on a short
 * phone.
 */
export const HIDE_TOAST_CLEARANCE_PX = 20;
/** sonner 1.7's phone layout: under this query its top toaster sits at `--mobile-offset-top`. */
const SONNER_PHONE_QUERY = '(max-width: 600px)';

/**
 * The hide toast's own place inside sonner's top-centre toaster: it opens
 * {@link HIDE_TOAST_CLEARANCE_PX} below the top of the conversation lane the stack sits
 * in (the docked start), or of the region the hero's head sits in under the toolbar
 * (`data-chat-start-host`, Round 20: the hero renders no scroll lane), so it is under the
 * console header and the thread toolbar at every width, and centred over that lane, so it
 * stays clear of the navigation and the history rail beside it. Outside both it opens
 * over the console's main region (`#socMain`, under the header); with neither, where
 * sonner puts it.
 *
 * The toaster sits `--offset-top` below the viewport top (`--mobile-offset-top` in
 * sonner's phone layout), so that offset is taken off `top`. Outside the phone layout
 * the toaster is centred on the viewport, so `left` moves the toast by the distance
 * between the viewport's centre and the lane's; in the phone layout the toast spans the
 * viewport, like the lane, and keeps sonner's sides.
 */
export function hideToastStyle(anchor: Element | null): React.CSSProperties | undefined {
  if (typeof document === 'undefined') return undefined;
  const frame =
    anchor?.closest('[data-chat-scroll-lane]') ??
    anchor?.closest('[data-chat-conversation]')?.querySelector('[data-chat-start-host]') ??
    document.getElementById('socMain');
  if (!frame) return undefined;
  const rect = frame.getBoundingClientRect();
  const below = Math.max(0, Math.round(rect.top)) + HIDE_TOAST_CLEARANCE_PX;
  const phone = typeof window.matchMedia === 'function' && window.matchMedia(SONNER_PHONE_QUERY).matches;
  if (phone) return { top: `calc(${below}px - var(--mobile-offset-top))` };
  const shift = rect.width > 0 ? Math.round(rect.left + rect.width / 2 - document.documentElement.clientWidth / 2) : 0;
  return { top: `calc(${below}px - var(--offset-top))`, left: `${shift}px` };
}

/** Ctrl+Z or ⌘Z (no Shift or Alt, not its auto-repeat, not mid-composition). */
export function isUndoHideKey(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'repeat' | 'isComposing'>,
): boolean {
  if (event.repeat || event.isComposing || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return false;
  const raw = event.key || '';
  // The physical key only when the layout typed no Latin character (the chat shortcut rule).
  return raw.toLowerCase() === 'z' || (nonLatinCharacter(raw) && event.code === 'KeyZ');
}

/** Lane width breakpoint (§5.2), in CSS px of the measured stack: two columns from here. */
export const TWO_COLUMNS_FROM = 560;
/** Below this lane height the greeting is visually hidden (§3.11). */
export const GREETING_MIN_LANE_HEIGHT = 480;
/** Below this lane height the docked start's mark is visually hidden (Round 20 D22). */
export const MARK_MIN_LANE_HEIGHT = 600;

/**
 * How long a loading start stack stays laid out but unseen before it shows skeletons
 * (closing pass). Live on the Demo a starters read landed in 10 to 350 ms (the cold
 * case-starter budget is 600 ms, PB3-6); within this wait the stack appears once, with
 * its cards, and nothing on it moves.
 */
export const STARTERS_SKELETON_DELAY_MS = 600;

/** The start tile's fixed height from two columns (Round 20 D7, 6.4): 104px. */
export const START_TILE_PX = 104;
/** The grid's gap (`gap-3`, Round 20 6.4). */
export const START_GRID_GAP_PX = 12;

export type StartColumns = 1 | 2;

/**
 * Columns and visible cards for a measured stack width (0 = not measured yet: narrow).
 * The hero is always two by two (Round 20 D7); the docked start keeps today's columns by
 * width, without the four-column row (3.3).
 */
export function startGrid(width: number, hero = false): { columns: StartColumns; count: 3 | 4 } {
  if (hero || width >= TWO_COLUMNS_FROM) return { columns: 2, count: 4 };
  return { columns: 1, count: 3 };
}

/** The local identity a card is hidden under (its opaque key, else its family). */
export function starterHideKey(starter: Pick<ChatStarter, 'id' | 'key'>): string {
  return starter.key ?? `id:${starter.id}`;
}

/**
 * The cards on screen, slot by slot (§3.9, §3.10, §5.6). The first `count` cards of the
 * server order fill the slots; the hide and Undo history is then replayed in order: a
 * hidden card's slot takes the next card of the server order that is neither on screen
 * nor hidden at that point, and every other slot is left alone; Undo puts the card back
 * into the slot it left (the card standing there returns to the reserve). Each slot keeps
 * its claims in hide order: an Undo drops only the claims above the restored card (the
 * stand-ins hidden from that slot after it), never the ones below it, so Undo in either
 * order ends with the first card hidden from a slot back in it. A slot with no card left
 * to take it closes. Anything hidden now that the (bounded) history no longer names still
 * leaves its slot the same way.
 */
export function starterSlots(
  starters: readonly ChatStarter[],
  hidden: Pick<HiddenStarters, 'keys' | 'log'>,
  count: number,
): ChatStarter[] {
  const order = starters.map(starterHideKey);
  const byKey = new Map(starters.map((starter) => [starterHideKey(starter), starter] as const));
  const slots: Array<string | null> = order.slice(0, Math.max(0, count));
  const used = new Set<string>(order.slice(0, Math.max(0, count)));
  /** Hidden as of the point the replay has reached. */
  const out = new Set<string>();
  /** A hidden card → the slot it left (Undo puts it back there). */
  const owner = new Map<string, number>();
  /** A slot → the cards hidden from it that still have a claim on it, oldest first. */
  const claims = new Map<number, string[]>();
  const fill = (index: number) => {
    const next = order.find((key) => !used.has(key) && !out.has(key)) ?? null;
    slots[index] = next;
    if (next) used.add(next);
  };
  for (const event of hidden.log) {
    if (event.type === 'hide') {
      out.add(event.key);
      const index = slots.indexOf(event.key);
      if (index < 0) continue;
      // Off screen now (and never picked while hidden): an Undo that finds no claim to
      // honour leaves it in the reserve, where a later stand-in can still pick it.
      used.delete(event.key);
      owner.set(event.key, index);
      claims.set(index, [...(claims.get(index) ?? []), event.key]);
      fill(index);
      continue;
    }
    out.delete(event.key);
    const index = owner.get(event.key);
    owner.delete(event.key);
    if (index === undefined) continue;
    // (A claim is only ever made by a card on screen, so it is in this order.)
    const stack = claims.get(index) ?? [];
    const position = stack.indexOf(event.key);
    // The stand-ins hidden from this slot after this card lose their claim on it (an
    // Undo of one of them later sends it to the reserve); the claims below it remain.
    if (position >= 0) {
      for (const later of stack.slice(position + 1)) owner.delete(later);
      claims.set(index, stack.slice(0, position));
    }
    if (slots.includes(event.key)) continue;
    const standIn = slots[index];
    if (standIn) used.delete(standIn);
    slots[index] = event.key;
    used.add(event.key);
  }
  for (const key of hidden.keys) out.add(key);
  for (let index = 0; index < slots.length; index += 1) {
    const key = slots[index];
    if (key && hidden.keys.has(key)) fill(index);
  }
  return slots.flatMap((key) => {
    const starter = key ? byKey.get(key) : undefined;
    return starter ? [starter] : [];
  });
}

/**
 * The catch-up line without the clauses of hidden cards (§3.9, §10.2): a clause sends
 * the same question as its family's card and carries the same key, so a card hidden
 * here takes its clause off the line at once (the server leaves the family out of the
 * next read). A clause goes when its own key is hidden or its family's card is; with no
 * clause left there is no line (the capability line shows). Undo brings it back.
 */
export function visibleCatchUp(
  info: Pick<ChatStartersInfo, 'starters' | 'catch_up'> | null,
  hiddenKeys: ReadonlySet<string>,
): ChatCatchUp | null {
  const line = info?.catch_up;
  if (!line || !line.clauses.length) return null;
  if (!hiddenKeys.size) return line;
  const hiddenFamilies = new Set<string>();
  for (const starter of [...(info?.starters ?? []), ...line.clauses.map((clause) => clause.starter)]) {
    if (hiddenKeys.has(starterHideKey(starter))) hiddenFamilies.add(starter.id);
  }
  const clauses = line.clauses.filter(
    (clause) => !hiddenKeys.has(starterHideKey(clause.starter)) && !hiddenFamilies.has(clause.starter.id),
  );
  if (clauses.length === line.clauses.length) return line;
  return clauses.length ? { ...line, clauses } : null;
}

/**
 * The height the stack keeps under the cards: the grid's floor (its tallest height
 * within one applied result and card count, or the skeleton it replaced) less its
 * natural height now; 0 when the grid is at least as tall as its floor.
 */
export function gridSpare(floor: number, natural: number): number {
  return floor > natural && natural > 0 ? Math.round(floor - natural) : 0;
}

/** The start tile's horizontal insets around its question (StarterCard: px-4). */
const CARD_TEXT_INSET_PX = 16 + 16;
/**
 * Start questions' widths on one line at text-base. A first load usually brings one long
 * question among typical ones: rendered start questions run from about 40 to 90
 * characters, most near 65, and a few near 75 and more.
 */
const TYPICAL_QUESTION_PX = 455;
/** One column's long question (Round 13 polish, measured live on Demo). */
const LONG_QUESTION_PX = 560;

/**
 * How many question lines a one-column skeleton card holds before any card was measured
 * here (Round 13 polish): at least two, more where the card is narrow enough that its
 * question needs them. From two columns every tile is one fixed height (two lines).
 */
export function skeletonQuestionLines(width: number, columns: StartColumns, slot = 0): number {
  if (columns > 1 || !(width > 0)) return 2;
  const text = width - CARD_TEXT_INSET_PX;
  if (!(text > 0)) return 2;
  const reference = slot === 0 ? LONG_QUESTION_PX : TYPICAL_QUESTION_PX;
  return Math.min(4, Math.max(2, Math.ceil(reference / text)));
}

/** Measure an element's width, and the height of the scroll lane it sits in. */
function useStackGeometry(node: HTMLElement | null): { width: number; laneHeight: number } {
  const [geometry, setGeometry] = React.useState({ width: 0, laneHeight: 0 });
  React.useLayoutEffect(() => {
    if (!node) return undefined;
    const lane = node.closest<HTMLElement>('[data-chat-scroll-lane]');
    const measure = () => {
      const width = Math.round(node.getBoundingClientRect().width);
      const laneHeight = lane ? lane.clientHeight : 0;
      setGeometry((prev) => (prev.width === width && prev.laneHeight === laneHeight ? prev : { width, laneHeight }));
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => measure());
    observer.observe(node);
    if (lane) observer.observe(lane);
    return () => observer.disconnect();
  }, [node]);
  return geometry;
}

export interface UseStartStackOptions {
  /** The tool catalogue (`/chat/context`): which category pills to show. */
  context: ChatContextInfo | null;
  /** The home starters; null when the viewer switched suggestions off (no request). */
  starters: ChatStartersController | null;
  /** The signed-in username (null when auth is off): the greeting's name. */
  principal?: string | null;
  /** A turn runs or a thread restores: cards and clauses are paused. */
  disabled?: boolean;
  /** A card or a catch-up clause was chosen (the host dispatches on its action). */
  onActivate: (starter: ChatStarter) => void;
  /** The keys of the cards on screen (the `viewed` event reports them). */
  onShownKeysChange?: (keys: string[]) => void;
  /**
   * The start screen is on screen. Turning false ends Undo (waiting dismissals post, their
   * toasts close), as leaving the start screen always did; so does unmounting.
   */
  active?: boolean;
  /** The hero (Round 20 D7): always two by two. */
  hero?: boolean;
  /**
   * The cards' read has not started yet (the conversation list is still unread): the stack
   * stays laid out but unseen, with no skeleton timer running, until it does (Round 21,
   * UIL 7.2: the page's one wait covers it, so a fresh chat reads as one wait).
   */
  readPending?: boolean;
}

export interface StartStack {
  context: ChatContextInfo | null;
  onActivate: (starter: ChatStarter) => void;
  headingId: string;
  reasonId: string;
  /** The greeting's first name (null: none). */
  name: string | null;
  /** The view nodes: Ctrl+Z, the measurements and the focus hand-offs read them. */
  setHeadNode: (el: HTMLElement | null) => void;
  setBodyNode: (el: HTMLElement | null) => void;
  width: number;
  laneHeight: number;
  columns: StartColumns;
  count: 3 | 4;
  hero: boolean;
  /** Cards and clauses are shown but not usable. */
  paused: boolean;
  bookRunning: boolean;
  visible: ChatStarter[];
  catchUp: ChatCatchUp | null;
  /**
   * The zone the catch-up label was written in (the operator zone, `ChatStartersInfo.timezone`),
   * named after a clock label (Round 21 UIG2-D4); null without one.
   */
  zone: string | null;
  loading: boolean;
  /** The read failed (or Retry is busy): the Retry row shows. */
  showError: boolean;
  /** Loading and still inside the 600ms wait: laid out but not shown. */
  waiting: boolean;
  /** The stack waited unseen once: it fades in when it shows. */
  waited: boolean;
  retryBusy: boolean;
  retryButtonRef: React.RefObject<HTMLButtonElement>;
  onRetry: () => void;
  onRetryBlur: (event: React.FocusEvent<HTMLButtonElement>) => void;
  /** The heights last measured for this viewer and width (one column), else null. */
  skeletonHeights: readonly number[] | null;
  setSkeletonGrid: (el: HTMLDivElement | null) => void;
  setGrid: (el: HTMLUListElement | null) => void;
  /** The grid's floor less its natural height (one column). */
  spare: number;
  activeIndex: number;
  cardRef: (index: number) => (el: HTMLButtonElement | null) => void;
  onCardKeyDown: (index: number, starter: ChatStarter) => (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  onCardFocus: (index: number) => void;
  hide: (starter: ChatStarter, index: number) => void;
  /** Below a 480px lane height the greeting is visually hidden (it still names the section). */
  shortLane: boolean;
  /** Below a 600px lane height the docked mark is visually hidden. */
  markHidden: boolean;
  /** One column while loading: the capability line keeps two lines' room. */
  reserveCatchUp: boolean;
}

export function useStartStack({
  context,
  starters,
  principal = null,
  disabled = false,
  onActivate,
  onShownKeysChange,
  active = true,
  hero = false,
  readPending = false,
}: UseStartStackOptions): StartStack {
  const headingId = React.useId();
  const reasonId = React.useId();
  const [headNode, setHeadNode] = React.useState<HTMLElement | null>(null);
  const [bodyNode, setBodyNode] = React.useState<HTMLElement | null>(null);
  const bodyGeometry = useStackGeometry(bodyNode);
  const headGeometry = useStackGeometry(headNode);
  const width = bodyGeometry.width || headGeometry.width;
  const laneHeight = bodyGeometry.laneHeight || headGeometry.laneHeight;
  const { columns, count } = startGrid(width, hero);
  const name = useGreetingName(principal);
  // The running promptbook lives outside any composer (it outlives a thread switch).
  const book = React.useSyncExternalStore(subscribePromptbook, getPromptbook, getPromptbook);
  const bookRunning = book?.status === 'running';
  const paused = disabled || bookRunning;
  const hidden = useHiddenStarters();

  /** Inside the head or the body (the stack's nodes; never the dock). */
  const inStack = React.useCallback(
    (el: Element | null) => !!el && (!!headNode?.contains(el) || !!bodyNode?.contains(el)),
    [bodyNode, headNode],
  );

  const info = starters?.info ?? null;
  const loading = !!starters && starters.loading;
  const failed = !!starters && !!starters.error && !info;
  // A loading stack is laid out but unseen until its cards land, or until
  // STARTERS_SKELETON_DELAY_MS has passed and the skeleton shows (closing pass).
  const [skeletonDue, setSkeletonDue] = React.useState(false);
  React.useEffect(() => {
    if (!loading) {
      setSkeletonDue(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setSkeletonDue(true), STARTERS_SKELETON_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [loading]);
  const visible = React.useMemo(() => starterSlots(info?.starters ?? [], hidden, count), [info, hidden, count]);
  const visibleSignature = visible.map(starterHideKey).join(',');
  const catchUp = React.useMemo(() => visibleCatchUp(info, hidden.keys), [info, hidden]);

  // The keys on screen, for the `viewed` event.
  const shownKeys = visible.map((starter) => starter.key).filter((key): key is string => !!key);
  const shownSignature = shownKeys.join(',');
  const onShownRef = React.useRef(onShownKeysChange);
  onShownRef.current = onShownKeysChange;
  // Only while the start screen shows (once it goes, the host keeps the last cards seen).
  React.useEffect(() => {
    if (!active) return;
    onShownRef.current?.(shownSignature ? shownSignature.split(',') : []);
  }, [active, shownSignature]);

  /* ------------------------------------------------------------ roving focus -- */
  const cardRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const [activeCard, setActiveCard] = React.useState(0);
  const activeIndex = visible.length ? Math.min(activeCard, visible.length - 1) : 0;
  const pendingFocus = React.useRef<number | null>(null);
  /** The card an Undo brought back: it takes focus when focus has nowhere better to be. */
  const undoFocus = React.useRef<string | null>(null);

  const focusCard = (index: number) => {
    setActiveCard(index);
    cardRefs.current[index]?.focus();
  };

  // After a hide, focus the card that took the slot (or the last one; the first pill
  // when no card is left). After an Undo, focus the card that came back when focus was
  // on the toast's Undo, on <body> or inside the stack (its stand-in has just gone).
  const visibleCount = visible.length;
  const visibleRef = React.useRef(visible);
  visibleRef.current = visible;
  const activeRef = React.useRef(activeIndex);
  activeRef.current = activeIndex;
  React.useLayoutEffect(() => {
    const restored = undoFocus.current;
    if (restored !== null) {
      undoFocus.current = null;
      const index = visibleRef.current.findIndex((starter) => starterHideKey(starter) === restored);
      const focused = document.activeElement;
      const strayFocus =
        !focused ||
        focused === document.body ||
        inStack(focused) ||
        !!(focused instanceof Element && focused.closest('[data-sonner-toaster]'));
      if (index >= 0 && strayFocus) {
        setActiveCard(index);
        cardRefs.current[index]?.focus();
        return;
      }
    }
    const index = pendingFocus.current;
    if (index === null) return;
    pendingFocus.current = null;
    if (!visibleCount) {
      bodyNode?.querySelector<HTMLElement>('[data-pill]')?.focus();
      return;
    }
    const next = Math.min(index, visibleCount - 1);
    setActiveCard(next);
    cardRefs.current[next]?.focus();
  }, [visibleSignature, visibleCount, bodyNode, inStack]);

  /**
   * This stack's hides whose Undo is still offered, by token, oldest first: the keyboard
   * Undo takes the newest, and leaving the start screen posts what is still waiting.
   */
  const hidesRef = React.useRef(new Map<number, { id: string; toastId: string; keyed: boolean }>());

  const hideWith = (starter: ChatStarter, index: number, fromKeyboard: boolean) => {
    // A paused card is shown but not usable: it cannot be hidden either (§3.9).
    if (paused) return;
    const id = starterHideKey(starter);
    // Recorded for the viewer this stack renders for: only that session posts it.
    const token = hideStarterLocally(id, starter.key ?? null, principal);
    if (fromKeyboard || cardRefs.current[index] === document.activeElement || inStack(document.activeElement)) {
      pendingFocus.current = index;
    }
    const toastId = `starter-hide-${token}`;
    const hides = hidesRef.current;
    hides.set(token, { id, toastId, keyed: !!starter.key });
    // The family is hidden on the server only once the toast closes without Undo.
    toast(HIDDEN_FOR_A_DAY, {
      id: toastId,
      duration: HIDE_TOAST_MS,
      position: HIDE_TOAST_POSITION,
      style: hideToastStyle(bodyNode ?? headNode),
      action: {
        label: 'Undo',
        onClick: () => {
          hides.delete(token);
          undoFocus.current = id;
          restoreStarterLocally(id, token);
        },
      },
      onAutoClose: () => {
        hides.delete(token);
        commitStarterDismissal(id, token);
      },
      onDismiss: () => {
        hides.delete(token);
        commitStarterDismissal(id, token);
      },
    });
  };

  /** Ctrl+Z / ⌘Z: undo the newest hide whose Undo is still offered (true: one was). */
  const undoLastHide = (): boolean => {
    const hides = hidesRef.current;
    for (const [token, entry] of Array.from(hides).reverse()) {
      hides.delete(token);
      // Its dismissal was already posted (the fallback ran): Undo can no longer keep it.
      if (entry.keyed && !pendingStarterDismissal(entry.id, token)) continue;
      undoFocus.current = entry.id;
      restoreStarterLocally(entry.id, token);
      // A dismissal by code fires no close callback; nothing is waiting to post anyway.
      toast.dismiss(entry.toastId);
      return true;
    }
    return false;
  };

  // Leaving the start screen (a send, another thread, another page, a sign-out) ends
  // Undo for its hides: each waiting dismissal is posted now, while the session is
  // still the one that hid it, and its toast closes, so nothing posts later under
  // whoever is signed in by then.
  const endUndo = React.useCallback(() => {
    const hides = hidesRef.current;
    for (const [token, entry] of Array.from(hides)) {
      commitStarterDismissal(entry.id, token);
      toast.dismiss(entry.toastId);
    }
    hides.clear();
  }, []);
  React.useEffect(() => {
    if (!active) endUndo();
  }, [active, endUndo]);
  React.useEffect(() => endUndo, [endUndo]);

  // Ctrl+Z / ⌘Z on the head or the body (a card, a clause, a pill). The composer's dock
  // is neither, so its own text undo is untouched.
  const undoRef = React.useRef(undoLastHide);
  undoRef.current = undoLastHide;
  React.useEffect(() => {
    const nodes = [headNode, bodyNode].filter((node): node is HTMLElement => !!node);
    if (!nodes.length) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isUndoHideKey(event)) return;
      if (undoRef.current()) event.preventDefault();
    };
    nodes.forEach((node) => node.addEventListener('keydown', onKeyDown));
    return () => nodes.forEach((node) => node.removeEventListener('keydown', onKeyDown));
  }, [headNode, bodyNode]);

  const onCardKeyDown = (index: number, starter: ChatStarter) => (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const n = visible.length;
    if (!n) return;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        focusCard((index + 1) % n);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        focusCard((index - 1 + n) % n);
        break;
      case 'Home':
        event.preventDefault();
        focusCard(0);
        break;
      case 'End':
        event.preventDefault();
        focusCard(n - 1);
        break;
      case 'Delete':
      case 'Backspace':
        event.preventDefault();
        // One hide per key press: a held key's auto-repeat would walk through every
        // card that takes the slot and hide each family in turn.
        if (event.repeat || paused) break;
        hideWith(starter, index, true);
        break;
      default:
        break;
    }
  };

  /* --------------------------------------------- hold fresh results (§3.10) -- */
  const pointerInside = React.useRef(false);
  const focusInside = React.useRef(false);
  const setHeld = starters?.setHeld;
  const [grid, setGrid] = React.useState<HTMLUListElement | null>(null);
  React.useEffect(() => {
    if (!grid || !setHeld) return undefined;
    const sync = () => setHeld(pointerInside.current || focusInside.current);
    const onPointerEnter = () => {
      pointerInside.current = true;
      sync();
    };
    const onPointerLeave = () => {
      pointerInside.current = false;
      sync();
    };
    const onFocusIn = () => {
      focusInside.current = true;
      sync();
    };
    const onFocusOut = (event: FocusEvent) => {
      if (grid.contains(event.relatedTarget as Node | null)) return;
      focusInside.current = false;
      sync();
    };
    grid.addEventListener('pointerenter', onPointerEnter);
    grid.addEventListener('pointerleave', onPointerLeave);
    grid.addEventListener('focusin', onFocusIn);
    grid.addEventListener('focusout', onFocusOut);
    return () => {
      grid.removeEventListener('pointerenter', onPointerEnter);
      grid.removeEventListener('pointerleave', onPointerLeave);
      grid.removeEventListener('focusin', onFocusIn);
      grid.removeEventListener('focusout', onFocusOut);
      // The grid went away: release any held result.
      pointerInside.current = false;
      focusInside.current = false;
      setHeld(false);
    };
  }, [grid, setHeld]);

  /* ------------------------------------------- the grid never gets shorter -- */
  // Within one applied result at one width, a hide or an Undo can bring a shorter card
  // into a row: the stack keeps the grid's tallest height it had (as a spacer under the
  // pills), so its box never shrinks and grows back. From two columns every card is one
  // fixed height, so this only ever acts on one column. A new result, another width, or
  // another number of cards starts from its own height. The skeleton the cards replace
  // hands its height over once. The floor becomes the stack's spare height, never a
  // height on the grid (a grid taller than its rows stretches them).
  const skeletonFloor = React.useRef<{ widthClass: string; height: number } | null>(null);
  const floorSignature = `${info?.as_of ?? ''}|${info?.expires_at ?? ''}|${width}|${columns}|${visibleCount}`;
  const [gridFloor, setGridFloor] = React.useState<{ signature: string; height: number; natural: number }>({
    signature: '',
    height: 0,
    natural: 0,
  });
  React.useLayoutEffect(() => {
    if (!grid) return undefined;
    const measure = () => {
      const height = Math.round(grid.getBoundingClientRect().height);
      const handed = skeletonFloor.current;
      skeletonFloor.current = null;
      const seed = handed && handed.widthClass === `${columns}:${width}` && visibleCount === count ? handed.height : 0;
      setGridFloor((prev) => {
        if (prev.signature !== floorSignature) return { signature: floorSignature, height: Math.max(height, seed), natural: height };
        const floor = Math.max(prev.height, height);
        return floor === prev.height && height === prev.natural ? prev : { signature: floorSignature, height: floor, natural: height };
      });
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => measure());
    observer.observe(grid);
    return () => observer.disconnect();
    // `visibleSignature`: a stand-in card of another height updates the spare at once.
  }, [grid, floorSignature, columns, width, visibleCount, count, visibleSignature]);
  const spare = gridFloor.signature === floorSignature ? gridSpare(gridFloor.height, gridFloor.natural) : 0;

  /* ------------------------------------------ the skeleton's height (polish) -- */
  // The cards' heights on screen, kept per principal and width class in the starters'
  // module cache: the next one-column skeleton here takes them, so the grid does not grow
  // when the cards arrive. From two columns the height is fixed.
  const widthClass = `${columns}:${width}`;
  React.useLayoutEffect(() => {
    if (!grid || !width) return undefined;
    const measure = () => {
      const heights = Array.from(grid.children, (child) => Math.round(child.getBoundingClientRect().height));
      if (heights.length === count) rememberStarterCardHeights(principal, widthClass, heights);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => measure());
    observer.observe(grid);
    return () => observer.disconnect();
  }, [grid, width, widthClass, count, principal, visibleSignature]);
  const measuredHeights = loading && columns === 1 ? starterCardHeights(principal, widthClass) : null;
  const skeletonHeights = measuredHeights && measuredHeights.length === count ? measuredHeights : null;
  // The skeleton grid's height, for the cards' floor above.
  const [skeletonGrid, setSkeletonGrid] = React.useState<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    if (!skeletonGrid) return undefined;
    const measure = () => {
      skeletonFloor.current = { widthClass, height: Math.round(skeletonGrid.getBoundingClientRect().height) };
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => measure());
    observer.observe(skeletonGrid);
    return () => observer.disconnect();
  }, [skeletonGrid, widthClass]);

  /* ------------------------------------------------------------------ retry -- */
  // Retry keeps its row (busy) while the read runs, so focus is never dropped to <body>:
  // when cards land, the grid's tab stop takes it (the first pill when no card is
  // allowed); when the read fails again, it stays on the same Retry button. The hand-off
  // belongs to that one Retry press: it lapses when the read settles without cards or
  // when the analyst moves focus elsewhere.
  const [retrying, setRetrying] = React.useState(false);
  const retryButtonRef = React.useRef<HTMLButtonElement>(null);
  const retryHadFocus = React.useRef(false);
  const retryBusy = retrying && loading;
  React.useEffect(() => {
    if (!retrying || loading) return;
    // The read settled. A success already handed focus over in the layout effect below
    // (layout effects run first); a failure keeps focus on Retry and ends the hand-off,
    // so a later background refresh never moves focus.
    retryHadFocus.current = false;
    setRetrying(false);
  }, [retrying, loading]);
  const onRetry = () => {
    if (retryBusy || !starters) return;
    retryHadFocus.current = document.activeElement === retryButtonRef.current;
    setRetrying(true);
    starters.retry();
  };
  const onRetryBlur = (event: React.FocusEvent<HTMLButtonElement>) => {
    // Focus moved on to something else: the hand-off no longer applies.
    if (event.relatedTarget) retryHadFocus.current = false;
  };
  const showError = failed || retryBusy;
  const waiting = (loading && !skeletonDue && !showError) || (readPending && !!starters && !info && !showError);
  // A stack that waited unseen fades in when it shows, once.
  const waited = React.useRef(false);
  if (waiting) waited.current = true;

  /* --------------------------------------- open at the end when it overflows -- */
  const phase = showError ? 'failed' : loading ? 'loading' : 'ready';
  React.useLayoutEffect(() => {
    if (!retryHadFocus.current || phase !== 'ready') return;
    retryHadFocus.current = false;
    // The Retry row left in this same commit: pick up only the focus it dropped. Focus
    // the analyst put somewhere else (the composer, say) stays where it is.
    const focused = document.activeElement;
    if (focused && focused !== document.body) return;
    const target = (visibleCount ? cardRefs.current[activeRef.current] : null) ?? bodyNode?.querySelector<HTMLElement>('[data-pill]');
    target?.focus();
  }, [phase, bodyNode, visibleCount]);
  React.useLayoutEffect(() => {
    const lane = bodyNode?.closest<HTMLElement>('[data-chat-scroll-lane]');
    if (lane && lane.scrollHeight > lane.clientHeight) lane.scrollTop = lane.scrollHeight;
    // `waiting`: the skeleton of a slow read arrives after the wait, in the same phase.
  }, [bodyNode, phase, laneHeight, waiting]);

  const shortLane = laneHeight > 0 && laneHeight < GREETING_MIN_LANE_HEIGHT;
  const markHidden = laneHeight > 0 && laneHeight < MARK_MIN_LANE_HEIGHT;
  // While the cards load in one column (a phone), the capability line keeps the room of
  // the two lines a catch-up line usually takes there, so the greeting does not move up
  // when it arrives (also while the read waits for the conversation list, `waiting`).
  const reserveCatchUp = (loading || waiting) && !showError && columns === 1;

  const cardRef = React.useCallback(
    (index: number) => (el: HTMLButtonElement | null) => {
      cardRefs.current[index] = el;
    },
    [],
  );

  return {
    context,
    onActivate,
    headingId,
    reasonId,
    name,
    setHeadNode,
    setBodyNode,
    width,
    laneHeight,
    columns,
    count,
    hero,
    paused,
    bookRunning,
    visible,
    catchUp,
    zone: info?.timezone || null,
    loading,
    showError,
    waiting,
    waited: waited.current,
    retryBusy,
    retryButtonRef,
    onRetry,
    onRetryBlur,
    skeletonHeights,
    setSkeletonGrid,
    setGrid,
    spare,
    activeIndex,
    cardRef,
    onCardKeyDown,
    onCardFocus: setActiveCard,
    hide: (starter, index) => hideWith(starter, index, false),
    shortLane,
    markHidden,
    reserveCatchUp,
  };
}
