/**
 * DelayedLoadingState: the shared `LoadingState` that keeps its geometry but stays invisible
 * (nothing drawn, nothing announced) for its first 200ms, then shows (Round 19 UIX SPEC 5.0).
 * A fast load never flashes a spinner, and a slow one still says what it is waiting for.
 * A panel frame on a page's first load uses it in place of a page-level ring, so the page
 * header and the strip are already there and nothing moves when the panels fill.
 */
import { cn } from '@/lib/cn';
import { LoadingState, type LoadingStateProps } from '@/design-system';
import { useDelayedFlag } from '@/soc/hooks/useDelayedFlag';

export interface DelayedLoadingStateProps extends LoadingStateProps {
  /** How long it stays invisible, in milliseconds. Default 200. */
  delayMs?: number;
}

export function DelayedLoadingState({ delayMs = 200, className, ...props }: DelayedLoadingStateProps) {
  const shown = useDelayedFlag(true, delayMs);
  return <LoadingState {...props} data-loading-delayed={shown ? 'shown' : 'waiting'} className={cn(!shown && 'invisible', className)} />;
}
DelayedLoadingState.displayName = 'DelayedLoadingState';

export default DelayedLoadingState;
