/**
 * Round 19 SRC (sources SPEC 5.3): one check of a test. A row at a reserved height with
 * its status glyph AND word (never colour alone), title, summary and duration; a
 * disclosure (Enter and Space toggle it) holds the evidence, "What to do", the fixes, the
 * requests it sent ("Requests", each with Copy request) and "Re-run this check".
 * Every string is the server's, rendered as plain text (#9).
 */
import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Circle,
  Info,
  Lock,
  MinusCircle,
  RotateCw,
  Wrench,
  XCircle,
  type LucideIcon,
} from 'lucide-react';

import { LoadingGlyph, LoadingState } from '@/design-system/loading';
import { cn } from '@/lib/cn';
import type { SourceTestCheck, SourceTestFix, SourceTestStatus } from '@/lib/types-sources';
import { Button } from '@/ui/button';

import { CheckEvidence, RequestBody } from './evidence';
import { STATUS_WORD } from './copyReport';

const SampleViewer = React.lazy(() => import('./SampleViewer'));

export const STATUS_GLYPH: Record<SourceTestStatus, { icon: LucideIcon; tone: string }> = {
  pass: { icon: CheckCircle2, tone: 'text-success-text' },
  warn: { icon: AlertTriangle, tone: 'text-warning-text' },
  fail: { icon: XCircle, tone: 'text-critical-text' },
  not_permitted: { icon: Lock, tone: 'text-muted-foreground' },
  skipped: { icon: MinusCircle, tone: 'text-muted-foreground' },
  info: { icon: Info, tone: 'text-info-text' },
};

export function StatusGlyph({ status, className }: { status: SourceTestStatus; className?: string }) {
  const g = STATUS_GLYPH[status] ?? STATUS_GLYPH.info;
  const Icon = g.icon;
  return <Icon className={cn('size-4 shrink-0', g.tone, className)} aria-hidden />;
}

export type RowPhase = 'waiting' | 'checking' | 'not_run' | 'done';

export interface CheckRowProps {
  id: string;
  title: string;
  phase: RowPhase;
  check: SourceTestCheck | null;
  /** A stored check (no evidence or calls) from the last saved test. */
  stored?: boolean;
  open: boolean;
  onToggle: () => void;
  /** Re-run this check alone (absent without `sources:manage`). */
  onRerun?: () => void;
  rerunning?: boolean;
  /** Apply a fix to the draft (absent where fixes do not apply). */
  onFix?: (fix: SourceTestFix) => void;
  /** The C18 sample viewer's controls. */
  sampleProps?: {
    view: 'read' | 'excluded';
    onView: (view: 'read' | 'excluded') => void;
  };
  notRunNote?: string | null;
  compact?: boolean;
  /** The source's feeds by id and name, so an evidence table names a feed as the page does. */
  feeds?: readonly { id: string; label: string }[];
}

function durationText(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export const CheckRow = React.forwardRef<HTMLLIElement, CheckRowProps>(function CheckRow(
  { id, title, phase, check, stored, open, onToggle, onRerun, rerunning, onFix, sampleProps, notRunNote, compact, feeds },
  ref,
) {
  const panelId = `check-${id}-detail`;
  const status = check?.status;
  const word = phase === 'waiting' ? 'Waiting' : phase === 'checking' ? 'Checking' : phase === 'not_run' ? 'Not run' : status ? STATUS_WORD[status] : '';
  const summary = phase === 'done' ? check?.summary ?? '' : phase === 'not_run' ? notRunNote ?? '' : '';
  const expandable = phase === 'done' && Boolean(check);
  const hasDetail =
    expandable &&
    (Boolean(check?.remediation) ||
      (check?.fixes?.length ?? 0) > 0 ||
      (check?.calls?.length ?? 0) > 0 ||
      Object.keys(check?.evidence ?? {}).length > 0 ||
      Boolean(onRerun));

  const glyph =
    phase === 'checking' || rerunning ? (
      <LoadingGlyph size="sm" className="size-4" aria-hidden />
    ) : phase === 'done' && status ? (
      <StatusGlyph status={status} />
    ) : (
      <Circle className="size-4 shrink-0 text-muted-foreground/60" aria-hidden />
    );

  const head = (
    <>
      <span className="mt-0.5 flex w-4 justify-center">{glyph}</span>
      <span className="min-w-0 flex-1 sm:flex sm:gap-2.5">
        <span
          className={cn(
            'block text-xs font-medium sm:w-24 sm:shrink-0',
            status === 'fail' ? 'text-critical-text' : status === 'warn' ? 'text-warning-text' : 'text-muted-foreground',
          )}
        >
          {word}
        </span>
        <span className="block min-w-0 flex-1">
          <span className="block text-sm font-medium text-foreground">{check?.title ?? title}</span>
          {summary ? <span className="mt-0.5 block whitespace-pre-wrap break-words text-xs text-muted-foreground">{summary}</span> : null}
        </span>
      </span>
      {phase === 'done' && check ? (
        <span className="shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{durationText(check.duration_ms)}</span>
      ) : null}
    </>
  );

  return (
    <li
      ref={ref}
      data-check-id={id}
      data-check-status={status ?? phase}
      className={cn(
        'border-t border-border/70 first:border-t-0',
        compact ? 'min-h-10' : 'min-h-12',
        // A row fades in over 120 ms as its group lands, none with reduced motion (SPEC 5.3).
        // "Waiting" is drawn by its muted word alone: a dimmed row fell under AA (SRC-X5).
        phase === 'done' && 'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:[animation-duration:120ms]',
      )}
    >
      {hasDetail ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {head}
          <ChevronRight
            className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground motion-safe:transition-transform', open && 'rotate-90')}
            aria-hidden
          />
        </button>
      ) : (
        <div className="flex w-full items-start gap-2.5 px-3 py-2.5 pr-9">{head}</div>
      )}
      {hasDetail && open && check ? (
        <div id={panelId} role="region" aria-label={`${check.title} details`} className="space-y-3 px-3 pb-3 pl-[2.375rem] sm:pl-[8.875rem]">
          {check.id === 'C18' && sampleProps ? (
            <React.Suspense fallback={<LoadingState layout="inline" label="Loading samples" />}>
              <SampleViewer check={check} view={sampleProps.view} onView={sampleProps.onView} />
            </React.Suspense>
          ) : (
            <CheckEvidence check={check} feeds={feeds} />
          )}
          {check.remediation ? (
            <div>
              <p className="text-xs font-medium text-foreground">What to do</p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-muted-foreground">{check.remediation}</p>
            </div>
          ) : null}
          {onFix && check.fixes.length ? (
            <div className="flex flex-wrap gap-2">
              {check.fixes.map((fix, i) => (
                <Button key={i} type="button" size="sm" variant="outline" onClick={() => onFix(fix)}>
                  <Wrench className="size-3.5" aria-hidden />
                  {fix.label}
                </Button>
              ))}
            </div>
          ) : null}
          {check.calls.length && !stored ? (
            <details className="group">
              <summary className="cursor-pointer text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Requests ({check.calls.length})
              </summary>
              <ul className="mt-2 space-y-2">
                {check.calls.map((call, i) => (
                  <li key={i} className="space-y-1">
                    <p className="font-mono text-xs text-foreground">
                      {call.method} {call.path}
                      <span className="ml-2 font-sans text-muted-foreground">
                        {call.timed_out ? 'did not answer' : `${call.status ?? 'no status'}, ${durationText(call.duration_ms)}`}
                      </span>
                    </p>
                    {call.body != null ? <RequestBody body={call.body} caption="Request body" /> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {onRerun ? (
            // Round 21 (FIX-X7): the button stays focusable while its check runs again
            // (`aria-disabled`, presses ignored), so a keyboard user keeps their place.
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-disabled={rerunning ? 'true' : undefined}
              onClick={rerunning ? undefined : onRerun}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
            >
              {rerunning ? <LoadingGlyph size="xs" aria-hidden /> : <RotateCw className="size-3.5" aria-hidden />}
              Re-run this check
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
});
