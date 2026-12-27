/**
 * The Hunts page's first-load wait (Round 21, UIL 7.2). The page loader records the start
 * of the wait it joined; a report region that joins the same wait continues it and keeps
 * the page's label, so the hand-over changes nothing on screen, while a report opened
 * later opens its own wait and reads "Loading the report".
 */
let pageWaitStart: number | undefined;

/** Record the wait the page loader joined. */
export function rememberHuntsPageWait(start: number | undefined): void {
  if (start !== undefined) pageWaitStart = start;
}

/** Whether a region that joined the wait starting at `start` continues the page's own. */
export function continuesHuntsPageWait(start: number | undefined): boolean {
  return start !== undefined && start === pageWaitStart;
}
