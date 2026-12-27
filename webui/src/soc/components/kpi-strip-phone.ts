/**
 * The phone collapse of a page's figure strip (Round 21 UIG2-D11): its words, its count and
 * its hide class, in one place, so `KpiStrip` and the Overview's own strip never differ.
 *
 * No React and no imports: a few constants, so a page that composes its own strip (the
 * Overview) never pulls `KpiStrip` in for them.
 */

/** How many tiles a strip shows below 640px until the viewer asks for all of them. */
export const PHONE_STRIP_TILES = 4;

/** The toggle's words while the strip is collapsed. */
export const SHOW_ALL_FIGURES = (n: number) => `Show all figures (${n})`;

/** The toggle's words while the strip is open. */
export const SHOW_FEWER_FIGURES = 'Show fewer figures';

/** The grid class that hides every tile after the fourth below 640px. */
export const PHONE_STRIP_HIDE = 'max-sm:[&>*:nth-child(n+5)]:hidden';
