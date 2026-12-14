/**
 * The density of a page's KPI strip (Round 19 UIX SPEC 5.0, sweep 4): `compact` below
 * 768px, `comfortable` from 768px, the same rule on every page, so no page sets its own
 * `density="compact"` any more.
 */
import { useIsMobile } from '@/soc/hooks/useMediaQuery';

export type StripDensity = 'compact' | 'comfortable';

/** The strip density for this viewport. */
export function useStripDensity(): StripDensity {
  return useIsMobile() ? 'compact' : 'comfortable';
}
