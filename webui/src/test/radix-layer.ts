/**
 * A modal Radix layer that takes Escape and presses (I52; dev-only, never bundled).
 *
 * Radix adds a dialog, sheet, alert dialog, modal menu or select list to its layer list in an
 * effect, and learns it is the top layer only on the re-render that follows: a scheduler task
 * when the layer mounted outside act, as one a case finds with `findBy` or `waitFor` does (it
 * opened after a load, a lazy chunk or a timer). Until that re-render the layer ignores Escape,
 * the zero-delay timer that attaches its outside press listener may not have run, and a modal
 * layer inherits the page's `pointer-events: none`, so user-event refuses a click inside it. A
 * loaded machine can run Testing Library's settle timer, and so the case's next line, first.
 * The re-render that makes a modal layer the top layer gives it an inline `pointer-events:
 * auto`, so a case waits for that before it presses Escape, presses outside or clicks inside.
 * A layer opened inside act (`fireEvent.click`, `user.click`) is ready when act returns.
 *
 * Only a modal layer, or a layer inside a modal one, carries the style: a tooltip, a hover card,
 * a non-modal popover or a non-modal sheet on its own never does, and waiting on one fails.
 */
import { waitFor } from '@testing-library/react';
import { expect } from 'vitest';

const LAYER = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]';

/**
 * Waits until the Radix layer that holds `element` (the layer itself, or anything inside it) is
 * the top layer, and returns `element`.
 */
export async function layerReady<T extends HTMLElement>(element: T): Promise<T> {
  const layer = element.closest<HTMLElement>(LAYER);
  if (!layer) throw new Error('layerReady: the element is not in a dialog, menu or list box');
  await waitFor(() => expect(layer).toHaveStyle({ pointerEvents: 'auto' }));
  return element;
}
