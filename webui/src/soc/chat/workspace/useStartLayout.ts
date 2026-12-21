/**
 * useStartLayout: which of the four layouts the conversation section shows (Round 20
 * CHATUI D7, D8, D22, SPEC 5.1, 5.2).
 *
 *   pending       the conversation list is loading: the toolbar reads "Chat", the regions
 *                 and the dock are laid out but hidden, at most 1,000ms (D8 (a))
 *   hero          a new chat with room: the head above the composer, the tiles below
 *   docked        the bottom-anchored start above the docked composer
 *   conversation  the transcript above the docked composer
 *
 * The decision, in order (5.1 item 2): case-scoped chat is `docked` or `conversation`,
 * never `hero` or `pending`; while the list has not resolved, `pending` until it does or
 * for at most 1,000ms, then `conversation` (with the restoring loader) when the per-viewer
 * hint says this viewer has history, else the start; a transcript with turns, a `replace`
 * (restoring, a restore failure) or a restore in progress is `conversation`; a pending send
 * intent (an Ask AI chip, "Ask about this", Ask again) is `conversation` with an empty
 * lane, so the question lands at the top with the dock already at the foot; a transcript
 * header ("Conversation not found", a retention note) forces `docked`, so the notice and
 * its Dismiss always show; otherwise a new chat is `hero` where it fits, else `docked`.
 *
 * Hero or docked is decided ONCE per start screen (5.1 item 3): at its first resolved
 * frame, on New chat and on a thread change, and again on a change of the conversation's
 * WIDTH only while the composer has neither focus nor a draft. A change of height alone
 * (a window resized vertically, a tablet's resizing keyboard) never re-decides: a hero
 * that no longer fits scrolls its region below. Hysteresis: `docked` becomes `hero` only
 * when the hero fits with 48px to spare; `hero` becomes `docked` as soon as it does not.
 */
import * as React from 'react';

export type StartLayoutKind = 'pending' | 'hero' | 'docked' | 'conversation';

/** The hero needs at least this conversation width (D7). */
export const HERO_MIN_WIDTH = 560;
/** Below this conversation width (45rem) the head reserves three lines for the catch-up. */
export const HERO_THREE_LINES_BELOW = 720;
/**
 * The section height the hero needs (5.2): 48 + 16 + 152 + 24 + 88 + 24 + 20 + 220 + 12 +
 * 28 + 20 = 652px; with the three-line head, 676px.
 */
export const HERO_FIT_PX = 652;
export const HERO_FIT_NARROW_PX = 676;
/** From `docked`, the hero needs this much more room (hysteresis). */
export const HERO_HYSTERESIS_PX = 48;
/** The pre-selection frame's ceiling (D8 (a)). */
export const PENDING_CEILING_MS = 1000;
/** The per-viewer layout hint (4.2): `history` or `empty`, layout only, never data. */
export const START_HINT_KEY = 'soc.chat.start-hint';

export type StartHint = 'history' | 'empty';

/** The section height the hero needs at a conversation width (5.2). */
export function heroFitHeight(width: number): number {
  return width < HERO_THREE_LINES_BELOW ? HERO_FIT_NARROW_PX : HERO_FIT_PX;
}

/**
 * Whether the hero fits a conversation of `width` x `height` (the section height, the
 * 48px toolbar included). `from` is the start layout shown now: from `docked` the hero
 * needs 48px more (hysteresis).
 */
export function heroFits(width: number, height: number, from: 'hero' | 'docked' | null = null): boolean {
  if (!(width >= HERO_MIN_WIDTH) || !(height > 0)) return false;
  const need = heroFitHeight(width) + (from === 'docked' ? HERO_HYSTERESIS_PX : 0);
  return height >= need;
}

/** The hint at the ceiling: a missing or unreadable value means `empty`. */
export function readStartHint(): StartHint {
  try {
    return window.localStorage?.getItem(START_HINT_KEY) === 'history' ? 'history' : 'empty';
  } catch {
    return 'empty';
  }
}

/** Written whenever the conversation list resolves (guarded; layout only). */
export function writeStartHint(hint: StartHint): void {
  try {
    window.localStorage?.setItem(START_HINT_KEY, hint);
  } catch {
    /* A layout hint only: the page renders correctly without it. */
  }
}

export interface StartLayoutInput {
  /** Case-scoped chat: never the hero or the pre-selection frame. */
  caseScoped: boolean;
  /** The conversation list resolved (`activeId !== undefined`). */
  listResolved: boolean;
  /** The transcript has turns. */
  hasTurns: boolean;
  /** A `replace` (restoring, a restore failure) or a restore in progress. */
  restoring: boolean;
  /** A send intent is on its way (an Ask AI chip, "Ask about this", Ask again). */
  sendPending: boolean;
  /** The transcript has a header ("Conversation not found", a retention note). */
  hasHeader: boolean;
  /** The measured conversation size (the section; 0 = not measured). */
  width: number;
  height: number;
  /** The composer has focus or holds a draft (a width change does not re-decide then). */
  composerEngaged: boolean;
  /** Changes with every start screen (New chat, a thread change). */
  startKey: string | number;
  /**
   * False when this start screen began with a send intent (an arrival): its start is the
   * docked one, never the hero, so a failed intent shows the docked start without moving
   * the dock (5.1 item 2).
   */
  heroAllowed?: boolean;
  /** Test seam: the hint read at the ceiling. */
  readHint?: () => StartHint;
}

export interface StartLayoutState {
  layout: StartLayoutKind;
  /** The ceiling passed with the list unresolved and the hint said `history`. */
  hintedHistory: boolean;
}

/** The start layout (hero or docked) for a fresh decision, or a re-decision from `from`. */
function decideStart(width: number, height: number, from: 'hero' | 'docked' | null): 'hero' | 'docked' {
  return heroFits(width, height, from) ? 'hero' : 'docked';
}

export function useStartLayout(input: StartLayoutInput): StartLayoutState {
  const { caseScoped, listResolved, hasTurns, restoring, sendPending, hasHeader, width, height, composerEngaged, startKey } = input;
  const heroAllowed = input.heroAllowed ?? true;
  const readHint = input.readHint ?? readStartHint;

  // The pre-selection frame's ceiling: once, from the first render.
  const [ceilingPassed, setCeilingPassed] = React.useState(false);
  React.useEffect(() => {
    if (caseScoped || listResolved || ceilingPassed) return undefined;
    const timer = window.setTimeout(() => setCeilingPassed(true), PENDING_CEILING_MS);
    return () => window.clearTimeout(timer);
  }, [caseScoped, ceilingPassed, listResolved]);
  const [hint, setHint] = React.useState<StartHint | null>(null);
  React.useEffect(() => {
    if (ceilingPassed && !listResolved && hint === null) setHint(readHint());
  }, [ceilingPassed, hint, listResolved, readHint]);

  // Hero or docked, decided once per start screen (see the module note).
  const [start, setStart] = React.useState<{ key: string | number; choice: 'hero' | 'docked'; width: number } | null>(null);
  const measured = width > 0 && height > 0;
  let choice: 'hero' | 'docked' | null = null;
  if (start && start.key === startKey) {
    choice = start.choice;
    // A width change re-decides only while the composer is neither focused nor holds a draft.
    if (width !== start.width && !composerEngaged && measured) choice = decideStart(width, height, start.choice);
  } else if (measured) {
    choice = decideStart(width, height, null);
  }
  React.useLayoutEffect(() => {
    if (choice === null) return;
    setStart((prev) => {
      if (prev && prev.key === startKey && prev.choice === choice && (prev.width === width || composerEngaged)) return prev;
      // Remember the width this choice was made at (a focused composer keeps the old one,
      // so the next width change after it blurs still re-decides).
      const at = prev && prev.key === startKey && composerEngaged ? prev.width : width;
      return { key: startKey, choice, width: at };
    });
  }, [choice, composerEngaged, startKey, width]);

  let layout: StartLayoutKind;
  let hintedHistory = false;
  const startLayout: 'hero' | 'docked' = caseScoped || !heroAllowed ? 'docked' : (choice ?? 'docked');
  if (caseScoped) {
    layout = hasTurns || restoring || sendPending ? 'conversation' : 'docked';
  } else if (!listResolved) {
    if (!ceilingPassed) layout = 'pending';
    else if ((hint ?? readHint()) === 'history') {
      layout = 'conversation';
      hintedHistory = true;
    } else layout = startLayout;
  } else if (hasTurns || restoring) {
    layout = 'conversation';
  } else if (sendPending) {
    layout = 'conversation';
  } else if (hasHeader) {
    layout = 'docked';
  } else {
    layout = startLayout;
  }
  return { layout, hintedHistory };
}
