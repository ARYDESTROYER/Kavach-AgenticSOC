/**
 * useDockGlide: the composer's dock glides between the hero and the foot (Round 20
 * CHATUI D7, SPEC 5.1 item 5).
 *
 * The dock is ONE node in one DOM place in every layout (moving it would blur the
 * focused textarea); a layout only changes what the regions around it hold and which one
 * grows, so the dock lands in its new place in a single layout pass. This hook makes that
 * move a glide (a CSS FLIP): it records the dock box's top after every commit, and when
 * the layout changes between `hero` and `conversation` it sets `transform:
 * translateY(previous − next)` on the dock's OUTER box (never on the composer inside it,
 * which the box's `overflow-hidden` would clip for the whole glide) with no transition,
 * forces a style read, then transitions `transform` to none over `--motion-pane` (350ms)
 * on `--motion-ease-spring`. Only the position changes; the composer's size never does.
 * Focus stays in the textarea and it accepts typing throughout. Under
 * `prefers-reduced-motion: reduce` nothing animates and no transform is ever set.
 */
import * as React from 'react';

import type { StartLayoutKind } from './useStartLayout';

/** The glide's transition (the CSS halves of the spring vocabulary, D17). */
export const DOCK_GLIDE_TRANSITION = 'transform var(--motion-pane, 350ms) var(--motion-ease-spring, cubic-bezier(0.2, 0, 0, 1))';

/**
 * The first exchange's fade after a glide from the hero (D7, D17, SPEC 5.1 item 5): it fades
 * in over 150ms once the glide's `--motion-pane` (350ms) has run, and stays hidden while it
 * waits (`fill-mode-backwards`), so it never shows, vanishes and fades. The delay is an
 * arbitrary `animation-delay` property: the delay shorthand with an arbitrary value matched
 * both Tailwind's `transition-delay` and the animate plugin's `animation-delay`, so the build
 * warned it was ambiguous and emitted no rule (review TAILWIND). Off under reduced motion.
 * Literal, so Tailwind's compiler sees it.
 */
export const FIRST_EXCHANGE_FADE =
  'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-safe:[animation-delay:var(--motion-pane,350ms)] motion-safe:fill-mode-backwards';

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/** Whether a change of layout moves the dock with a glide (the hero and the foot). */
export function glides(previous: StartLayoutKind | null, next: StartLayoutKind): boolean {
  if (!previous || previous === next) return false;
  return (previous === 'hero' && next === 'conversation') || (previous === 'conversation' && next === 'hero');
}

export function useDockGlide(dock: React.RefObject<HTMLElement>, layout: StartLayoutKind): void {
  const lastTop = React.useRef<number | null>(null);
  const lastLayout = React.useRef<StartLayoutKind | null>(null);
  /** A glide is running: the box's measured top is a moving one until it ends. */
  const gliding = React.useRef(false);

  React.useLayoutEffect(() => {
    const el = dock.current;
    if (!el) return;
    const previous = lastLayout.current;
    lastLayout.current = layout;
    const top = el.getBoundingClientRect().top;
    const from = lastTop.current;
    lastTop.current = top;
    if (!glides(previous, layout) || from === null || reducedMotion()) return;
    const delta = from - top;
    if (Math.abs(delta) < 1) return;
    el.style.transition = 'none';
    el.style.transform = `translateY(${delta}px)`;
    // Commit the start position before the transition is set.
    void el.getBoundingClientRect();
    el.style.transition = DOCK_GLIDE_TRANSITION;
    el.style.transform = '';
    gliding.current = true;
    let timer = 0;
    const done = () => {
      window.clearTimeout(timer);
      gliding.current = false;
      el.style.transition = '';
      el.removeEventListener('transitionend', done);
    };
    el.addEventListener('transitionend', done);
    // A transition that never ends (a hidden tab) still releases the box.
    timer = window.setTimeout(done, 600);
  }, [dock, layout]);

  // Keep the recorded top current while nothing glides (a resize, the rail toggling).
  React.useLayoutEffect(() => {
    const el = dock.current;
    if (!el || gliding.current) return;
    lastTop.current = el.getBoundingClientRect().top;
  });
}
