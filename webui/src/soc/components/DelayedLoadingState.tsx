/**
 * DelayedLoadingState: the shared `LoadingState`, kept for its callers (Round 19 UIX SPEC
 * 5.0). Since Round 21 (UIL L3, UIL-D5) every `LoadingState` waits 200ms before its ring and
 * words show, in CSS (`.loading-reveal`), while its frame draws at once; so this is that
 * same loader, with no timer of its own. A fast load never flashes a spinner, and a slow
 * one still says what it is waiting for.
 */
import { LoadingState, type LoadingStateProps } from '@/design-system/loading';

export type DelayedLoadingStateProps = LoadingStateProps;

export function DelayedLoadingState(props: DelayedLoadingStateProps) {
  return <LoadingState {...props} />;
}
DelayedLoadingState.displayName = 'DelayedLoadingState';

export default DelayedLoadingState;
