/**
 * `useDelayedFlag(active, ms)`: true once `active` has held for `ms` (Round 19 UIX SPEC
 * 5.0). A blocking loader renders invisible (its geometry kept, nothing announced) for
 * its first 200ms and only then shows, so a fast load never flashes a spinner. Back to
 * false at once when `active` ends.
 */
import * as React from 'react';

export function useDelayedFlag(active: boolean, ms = 200): boolean {
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => {
    if (!active) {
      setShown(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setShown(true), Math.max(0, ms));
    return () => window.clearTimeout(timer);
  }, [active, ms]);
  return active && shown;
}
