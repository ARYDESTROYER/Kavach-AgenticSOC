/**
 * The engine's shared strings (Round 21 TOUR SPEC 6.10, final). Static bundle text,
 * rendered as text nodes. British spelling, sentence case, no dashes; the middle dot U+00B7
 * in the progress line, the ellipsis U+2026 in the opening line, the curly apostrophe U+2019.
 */
export const TOUR_COPY = {
  next: 'Next',
  back: 'Back',
  done: 'Done',
  close: 'Close the tour',
  missing: 'This part is not on screen right now.',
  paused: 'Tour paused',
  pausedHint: 'Resume it from the Help Center or search.',
  blocked: 'The tour did not start',
  blockedHint: 'Save or discard your changes on this page, then start the tour again.',
  loadFailed: 'The tour could not load',
  loadFailedHint: 'Check your connection and try again.',
  take: 'Take the tour',
  takeAgain: 'Take it again',
  resume: 'Resume',
  resumeTour: 'Resume the tour',
  takePage: 'Take the tour of this page',
  takeTriage: 'Take the triage tour',
  takeChat: 'Take the chat tour',
  newToChat: 'New to chat?',
  notTaken: 'Not taken',
  taken: 'Taken',
  inProgress: 'In progress',
  updated: 'Updated since you took it',
  panelTitle: 'Guided tours',
  panelCaption: 'Short walkthroughs you can take at any time.',
  settingsLink: 'Tour offers in Settings',
  offerTitle: 'Take a tour of the Console',
  offerBody:
    'A one-minute tour shows how the Console is laid out and where to find help. Every tour stays in the Help Center.',
  offerTake: 'Take the tour',
  offerLater: 'Not now',
  offerNever: 'Don\u2019t show again',
} as const;

/** "{Tour title} · Step {n} of {total}". */
export const progressLine = (title: string, n: number, total: number): string => `${title} \u00b7 Step ${n} of ${total}`;

/** "Next tour: {title}". */
export const nextTourLabel = (title: string): string => `Next tour: ${title}`;

/** "Opening {page label}…". */
export const openingLine = (page: string): string => `Opening ${page}\u2026`;

/** "Take the tour: {title}" and "Resume the tour: {title}" (search and What's new). */
export const takeTourLabel = (title: string): string => `Take the tour: ${title}`;
export const resumeTourLabel = (title: string): string => `Resume the tour: ${title}`;

/** "About 1 minute", "About {n} minutes". */
export function tourMinutesText(minutes: number): string {
  const n = Math.max(1, Math.round(minutes));
  return n === 1 ? 'About 1 minute' : `About ${n} minutes`;
}
