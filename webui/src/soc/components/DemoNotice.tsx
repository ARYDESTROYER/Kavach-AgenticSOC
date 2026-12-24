/**
 * DemoNotice: the one way a page says Demo mode is shaping what it shows (Round 19 UIF,
 * sweep finding 11). Before, Demo notices came in six styles (a muted line, a lock line, a
 * line under a callout, right-aligned header text, an amber badge on panel titles) and two
 * spellings. Now: one quiet line under the page header (or at the top of a panel or sheet),
 * the Demo chip's flask glyph, "Demo mode:" in the foreground ink, then the page's own plain
 * sentence in muted text. The interface spelling is "Demo mode" (sentence case).
 *
 *   {demo.active ? <DemoNotice>Agent activity is demo data; sign-ins and settings changes are real.</DemoNotice> : null}
 *
 * The caller decides when it shows (it knows what Demo mode changes on its page). The top
 * bar chip stays the only amber Demo signal.
 */
import * as React from 'react';
import { FlaskConical } from 'lucide-react';

import { cn } from '@/lib/cn';

/** The interface name of Demo mode, in sentence case. */
export const DEMO_MODE_LABEL = 'Demo mode';

export interface DemoNoticeProps {
  /** The page's own sentence about what Demo mode changes here (plain text). */
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
  /** A guided tour anchor (`<area>.<name>`, Round 21 TOUR-D24). */
  'data-tour'?: string;
}

export function DemoNotice({ children, className, 'data-testid': testId, 'data-tour': tour }: DemoNoticeProps) {
  return (
    <p
      data-demo-notice=""
      data-testid={testId}
      data-tour={tour}
      className={cn('flex items-start gap-1.5 text-sm text-muted-foreground', className)}
    >
      <FlaskConical className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">
        <span className="font-medium text-foreground">{DEMO_MODE_LABEL}:</span> {children}
      </span>
    </p>
  );
}
DemoNotice.displayName = 'DemoNotice';

export default DemoNotice;
