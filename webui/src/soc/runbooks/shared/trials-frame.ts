/**
 * The Trials panel's body box (Round 21, UIL L8). It holds at least a table header and one
 * trial row, so the common answers, no trial and one, land at the height the first load
 * drew: the library's Suspense fallback and the panel's own loading table both sit in it.
 */
export const TRIALS_BODY_CLASS = 'min-h-[6.5rem]';
