/**
 * Runbook trials: the small shared pieces of the Trial view (Round 17): a case link, the
 * progress meter, a figure with its explanation, and a labelled fact. Every value renders
 * as a text node (#9).
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import { ExplainTrigger } from '@/design-system/explain';
import type { Explanation } from '@/lib/explain/types';
import { pageHash } from '@/soc/router';
import { useRouteLinkClick } from '@/soc/route-link';

/** A case number that opens the case in Case Manager; a plain click goes through the router. */
export function TrialCaseLink({ caseId, label }: { caseId: string; label: string }) {
  const href = pageHash('case_manager', { caseId });
  const onClick = useRouteLinkClick(href);
  return (
    <a
      href={href}
      onClick={onClick}
      className="rounded-sm font-mono text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-trial-case={caseId}
    >
      {label || caseId}
    </a>
  );
}

/**
 * Progress toward a number (paired cases toward the target, days toward the minimum): a
 * thin bar on the muted track and the words beside it. The words carry the fact; the bar
 * is a progressbar for assistive technology too.
 */
export function TrialMeter({
  label,
  value,
  max,
  text,
  tone = 'info',
}: {
  label: string;
  value: number;
  max: number;
  text: React.ReactNode;
  tone?: 'info' | 'success';
}) {
  const share = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className="min-w-0 space-y-1.5" data-trial-meter={label}>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="min-w-0 truncate text-right text-foreground">{text}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(value, max)}
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn('h-full rounded-full', tone === 'success' ? 'bg-success' : 'bg-info')}
          style={{ width: `${(share * 100).toFixed(1)}%` }}
        />
      </div>
    </div>
  );
}

/** A figure with its explanation (hover line, click panel); plain text without one. */
export function TrialFigure({ explanation, children, className }: {
  explanation: Explanation | null;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('tabular-nums', className)}>
      <ExplainTrigger explanation={explanation}>{children}</ExplainTrigger>
    </span>
  );
}

/** A term and its value in a definition list. */
export function TrialFact({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-base font-semibold text-foreground">{children}</dd>
      {hint ? <dd className="text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}
