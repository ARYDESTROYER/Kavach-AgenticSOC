/**
 * PageTransition: the route/page swap wrapper (webui-motion section 5.2), ENTER ONLY
 * since Round 19 (UIX SPEC 5.15).
 *
 * The keyed `m.div` remounts on every route change and plays `pageVariants` from
 * `hidden` to `show`: a 120ms fade and a 4px rise on the UI spring. The outgoing page
 * unmounts at once. Round 10 wrapped this in `AnimatePresence mode="wait"`, which held
 * the next page back until the outgoing one finished a 120ms exit tween; the page header
 * now shows within the first frames of a route change.
 *
 * `data-route-transition` marks the moving surface for the smoothness measurement
 * (`docs/research/2026-12-round19/ui/measure-smoothness.mjs`, reduced motion check).
 * Reduced motion (`MotionConfig reducedMotion="user"`) keeps the fade only, and the page
 * starts from the `still` variant, so even the first frame carries no offset.
 */
import * as React from 'react';
import { m, useReducedMotionConfig } from 'motion/react';
import { pageVariants } from './variants';

export interface PageTransitionProps {
  /** A stable, unique key per route (the page id): a new key replays the enter. */
  routeKey: string;
  /** Layout classes for the animated content wrapper. */
  className?: string;
  children: React.ReactNode;
}

export function PageTransition({
  routeKey,
  className,
  children,
}: PageTransitionProps): React.ReactElement {
  // The provider's `reducedMotion` setting ("user": the device preference) decides.
  const reduce = useReducedMotionConfig();
  return (
    <m.div
      key={routeKey}
      className={className}
      variants={pageVariants}
      initial={reduce ? 'still' : 'hidden'}
      animate="show"
      data-route-transition=""
    >
      {children}
    </m.div>
  );
}

export default PageTransition;
