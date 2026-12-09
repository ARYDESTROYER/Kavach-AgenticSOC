/**
 * PanelLink: the one grammar for a link in a panel's title row (Round 18, UI/UX item 17).
 *
 * The Overview's panel headers carried three different links: "Detail →" as a ghost button
 * with a tinted hover fill and a typed arrow, "View all" as a plain text button with no
 * arrow, and the flow's "Review →" with its own arrow. A panel link is now always the same:
 * 14px medium text in the primary ink, underlined on hover (never a fill, never a dimmed
 * ink: the primary is measured 4.5:1 on the panel and its hovered row), a trailing arrow
 * icon that is decorative (the words name the action), the shared focus ring, and a target
 * of at least 24px (WCAG 2.5.8).
 *
 * A separate entry, `@/design-system/panel-link`, never the barrel: the barrel rides the
 * entry chunk, and a panel link is only ever drawn by a lazy page.
 *
 * SECURITY (#9): the children are the caller's words; pass plain text.
 */
import * as React from 'react';
import { ArrowRight } from 'lucide-react';

import { cn } from '@/lib/cn';

/** The panel link classes: also for a link that must stay an `<a>` (a router link). */
export const PANEL_LINK_CLASS =
  'inline-flex min-h-6 shrink-0 items-center gap-1 rounded-sm text-sm font-medium text-primary ' +
  'underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background';

export interface PanelLinkProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** The words of the action ("View all", "Detail"); the arrow is added. */
  children: React.ReactNode;
}

/** A panel title-row link that acts in place (navigates through the router, opens a sheet). */
export const PanelLink = React.forwardRef<HTMLButtonElement, PanelLinkProps>(function PanelLink(
  { children, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} data-panel-link="" className={cn(PANEL_LINK_CLASS, className)} {...rest}>
      {children}
      <ArrowRight className="size-3.5 shrink-0" aria-hidden />
    </button>
  );
});
