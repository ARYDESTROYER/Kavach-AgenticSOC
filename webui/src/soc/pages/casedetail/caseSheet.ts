/**
 * The case's own non-modal side sheets (Round 17 review): the Summary's Decision record and
 * "How this case was built", the auto-close review and the narrow-pane facts sheet. Each is
 * a Radix dialog in its own portal, beside the case rather than over it, so three things
 * that hold for other dialogs must not hold for these:
 *
 *   - a pointer or focus inside one is not "outside" the case: in the sheet presentation
 *     (a case opened from the Overview or Investigate is itself a modal sheet) a click in
 *     the Decision record must never dismiss the case behind it;
 *   - an open one does not take the case's keyboard: Alt+1 to Alt+6 and J and K still work
 *     while it is open (a real modal dialog, a palette or a confirm dialog still blocks
 *     them);
 *   - the modal case sheet's scroll lock does not stop the wheel inside one (its lock
 *     listens on the document and lets only its own content scroll).
 *
 * They carry {@link CASE_SHEET_ATTR}; spread {@link CASE_SHEET_PROPS} on each
 * `SheetContent`.
 */
import type * as React from 'react';

/** The attribute every case-owned side sheet carries. */
export const CASE_SHEET_ATTR = 'data-case-sheet';

/** Wheel and touch moves inside a case sheet scroll it, never reach a scroll lock behind. */
const keepScrollLocal = (event: React.SyntheticEvent) => event.stopPropagation();

/** The props a case-owned side sheet's `SheetContent` takes. */
export const CASE_SHEET_PROPS = {
  [CASE_SHEET_ATTR]: '',
  onWheel: keepScrollLocal,
  onTouchMove: keepScrollLocal,
} as const;

/** True when `target` is inside a case-owned side sheet. */
export function inCaseSheet(target: EventTarget | null | undefined): boolean {
  return typeof Element !== 'undefined' && target instanceof Element && Boolean(target.closest(`[${CASE_SHEET_ATTR}]`));
}

/**
 * True while a dialog other than the case's own side sheets is open: a modal surface (a
 * palette, a confirm dialog, a rule sheet) owns the keyboard then.
 */
export function blockingDialogOpen(root: ParentNode | null = typeof document === 'undefined' ? null : document): boolean {
  if (!root) return false;
  return Array.from(root.querySelectorAll('[role="dialog"][data-state="open"]')).some(
    (dialog) => !dialog.hasAttribute(CASE_SHEET_ATTR),
  );
}
