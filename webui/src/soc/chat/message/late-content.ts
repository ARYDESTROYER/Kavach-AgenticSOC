/**
 * Late content (Round 20 CHATUI, M1): the lazy answer blocks replace their placeholders
 * after the transcript has opened at its latest turn. A placeholder the block outgrows
 * (a Brief, an entity card: outside the equality claim) would push the action row and
 * the follow-ups down for one frame before the lane's ResizeObserver catches up, which
 * the browser counts as a layout shift. The transcript provides this callback and the
 * blocks call it from a layout effect when they land, so the lane re-runs its follow rule
 * in the same commit, before the frame is drawn.
 */
import * as React from 'react';

export const LateContentContext = React.createContext<(() => void) | null>(null);

/** Tell the transcript that late content just landed (once, when the caller mounts). */
export function useLateContentLanded(): void {
  const landed = React.useContext(LateContentContext);
  React.useLayoutEffect(() => {
    landed?.();
  }, [landed]);
}
