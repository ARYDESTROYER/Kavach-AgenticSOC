/**
 * When a tour step hides (Round 21 TOUR-D22): only while a modal dialog is open. A modal
 * makes the step inert anyway, and following a step's advice (a help tip, a menu, a case
 * sheet, an inspector beside the page) must not hide it.
 *
 * A modal dialog is an open `[role="dialog"]` or `[role="alertdialog"]` (`data-state="open"`,
 * the Radix convention) that is not inside a popper wrapper (a popover), not one of a case's
 * own side sheets (`data-case-sheet`) and not an inspector beside the page
 * (`data-sheet-modal="false"`). The palette and What's new are modal dialogs. A tour step
 * carries no `data-state`, so it never matches.
 */
const OPEN_DIALOGS = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';

export function modalDialogOpen(root: ParentNode | null = typeof document === 'undefined' ? null : document): boolean {
  if (!root) return false;
  return Array.from(root.querySelectorAll(OPEN_DIALOGS)).some(
    (dialog) =>
      !dialog.closest('[data-radix-popper-content-wrapper]') &&
      !dialog.hasAttribute('data-case-sheet') &&
      dialog.getAttribute('data-sheet-modal') !== 'false',
  );
}
