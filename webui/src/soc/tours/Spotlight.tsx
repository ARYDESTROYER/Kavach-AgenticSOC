/**
 * The spotlight (Round 21 TOUR-D11): a 2px ring in `--ring` 4px outside the anchor, kept 2px
 * inside the viewport, and on desktop a light dim outside the ring (a spread shadow, 20% in
 * light, 50% in dark). No dim in the sheet layout. In forced colours the ring is `Highlight`
 * and the dim disappears (the user agent drops box shadows). It never takes a pointer, is
 * hidden from assistive technology and sits at `z-[41]`: above the `z-40` navigation and the
 * `z-30` top bar, under dialogs, sheets, menus and popovers (`z-50`). No transition.
 */
import * as React from 'react';
import { createPortal } from 'react-dom';

import { cn } from '@/lib/cn';
import type { Box } from './place';

export interface SpotlightProps {
  box: Box;
  /** The light dim outside the ring (desktop only). */
  dim: boolean;
}

export function Spotlight({ box, dim }: SpotlightProps): React.ReactPortal | null {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      data-tour-spotlight=""
      aria-hidden="true"
      className={cn(
        'pointer-events-none fixed z-[41] rounded-lg outline outline-2 outline-[hsl(var(--ring))] forced-colors:outline-[Highlight]',
        dim &&
          'shadow-[0_0_0_9999px_hsl(var(--shadow-color)/0.20)] dark:shadow-[0_0_0_9999px_hsl(var(--shadow-color)/0.50)]',
      )}
      // Placed with a transform, not top and left: when the page moves the target (content
      // loading above it), the ring follows without a layout shift of its own.
      style={{ top: 0, left: 0, width: box.width, height: box.height, transform: `translate(${box.left}px, ${box.top}px)` }}
    />,
    document.body,
  );
}
