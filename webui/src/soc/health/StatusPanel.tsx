/**
 * Health › the status panel (HEALTH SPEC 6.3): the verdict as a word with its icon, the
 * server's sentence (and, once, the restart line of HEALTH-D13), one row per problem with
 * its title, detail and "Since" or "Noticed" line in the viewer's zone and its link, the
 * second-process warning row when two processes answer in turn, up to four notes with a
 * "Show more" disclosure, and one line naming what could not be measured.
 *
 * The verdict word is the visual heading; a visually hidden `h3` "Status" names the panel.
 * Colour is never the only carrier: the word is (forced colours keep it).
 */
import * as React from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';

import { cn } from '@/lib/cn';
import { ExplainTrigger } from '@/design-system/explain';
import { Panel } from '@/design-system/panel';
import { StatusDot } from '@/design-system/status-dot';
import type { BoundTimeFormat } from '@/soc/appearance';
import type { HealthCheck, HealthSectionId, RuntimeHealth } from '@/lib/types-health';

import {
  HEALTH_COPY,
  SEVERITY_WORDS,
  UNKNOWN_LABELS,
  VERDICT_WORDS,
  checkDetail,
  checkTitle,
  reasonClause,
  sinceLine,
} from './copy';
import { explainVerdict } from './explain';
import { openablePage, splitChecks, viewerLink, type CanFn } from './health-view';
import { CheckLink } from './parts';

const VERDICT_ICON = {
  healthy: { Icon: CheckCircle2, className: 'text-success-text' },
  degraded: { Icon: AlertTriangle, className: 'text-warning-text' },
  unhealthy: { Icon: XCircle, className: 'text-critical-text' },
} as const;

/** How many notes show before "Show {n} more notes". */
export const NOTES_SHOWN = 4;

export interface StatusPanelProps {
  health: RuntimeHealth;
  t: BoundTimeFormat;
  can: CanFn;
  /** The restart line's time (HEALTH-D13), while it applies. */
  restartAt: string | null;
  secondProcess: boolean;
}

function ProblemRow({
  check,
  t,
  can,
  hidden,
}: {
  check: HealthCheck;
  t: BoundTimeFormat;
  can: CanFn;
  hidden: ReadonlySet<HealthSectionId>;
}) {
  const ctx = { t };
  const title = checkTitle(check, ctx);
  const detail = checkDetail(check, ctx, openablePage(check.link, can));
  const since = sinceLine(check, t);
  const link = viewerLink(check, can, hidden);
  return (
    <li
      className="grid gap-x-6 gap-y-1 py-4 first:pt-0 last:pb-0 sm:grid-cols-[9.5rem_minmax(0,1fr)_auto]"
      data-health-problem={check.key}
    >
      <StatusDot tone={check.severity === 'unhealthy' ? 'critical' : 'warning'} className="self-start text-foreground">
        {SEVERITY_WORDS[check.severity]}
      </StatusDot>
      <div className="min-w-0">
        <p className="text-base font-medium text-foreground">{title}</p>
        {detail ? <p className="mt-0.5 text-sm text-muted-foreground">{detail}</p> : null}
        {since ? <p className="mt-1 text-xs tabular-nums text-muted-foreground">{since}</p> : null}
      </div>
      {link ? (
        <div className="pt-1 sm:pt-0">
          <CheckLink target={link} />
        </div>
      ) : (
        <span aria-hidden="true" />
      )}
    </li>
  );
}

function NoteRow({ check, t, can }: { check: HealthCheck; t: BoundTimeFormat; can: CanFn }) {
  const ctx = { t };
  const detail = checkDetail(check, ctx, openablePage(check.link, can));
  return (
    <li className="flex gap-2.5 text-sm" data-health-note={check.key}>
      <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
      <p className="min-w-0 text-muted-foreground">
        <span className="font-medium text-foreground">{checkTitle(check, ctx)}.</span>
        {detail ? ` ${detail}` : null}
      </p>
    </li>
  );
}

export function StatusPanel({ health, t, can, restartAt, secondProcess }: StatusPanelProps) {
  const headingId = React.useId();
  const notesId = React.useId();
  const [allNotes, setAllNotes] = React.useState(false);
  const { verdict, sentence, unknowns } = health.summary;
  const { problems, notes } = splitChecks(health.summary.checks);
  const hidden = React.useMemo(
    () => new Set(health.summary.sections.filter((s) => s.state === 'hidden').map((s) => s.id)),
    [health.summary.sections],
  );
  const { Icon, className: iconClass } = VERDICT_ICON[verdict];
  const shownNotes = allNotes ? notes : notes.slice(0, NOTES_SHOWN);
  const extraNotes = notes.length - NOTES_SHOWN;

  return (
    <Panel as="section" aria-labelledby={headingId} data-testid="health-status" data-verdict={verdict}>
      <h3 id={headingId} className="sr-only">
        {HEALTH_COPY.statusHeading}
      </h3>
      <div className="flex items-center gap-2">
        <Icon className={cn('size-5 shrink-0', iconClass)} aria-hidden />
        <p className="text-xl font-semibold text-foreground">
          <ExplainTrigger explanation={explainVerdict(health)}>
            <span data-testid="health-verdict">{VERDICT_WORDS[verdict]}</span>
          </ExplainTrigger>
        </p>
      </div>
      <p className="mt-1 text-base text-muted-foreground sm:pl-7" data-testid="health-sentence">
        {sentence}
        {restartAt ? <> {HEALTH_COPY.restart(t.dayTime(restartAt))}</> : null}
      </p>

      {problems.length || secondProcess ? (
        <ul className="mt-4 divide-y divide-border/70 border-t border-border/70 pt-4" aria-label="Problems">
          {secondProcess ? (
            <li
              className="grid gap-x-6 gap-y-1 py-4 first:pt-0 last:pb-0 sm:grid-cols-[9.5rem_minmax(0,1fr)_auto]"
              data-health-problem="second_process"
            >
              <StatusDot tone="warning" className="self-start text-foreground">
                {SEVERITY_WORDS.degraded}
              </StatusDot>
              <div className="min-w-0">
                <p className="text-base font-medium text-foreground">{HEALTH_COPY.secondProcessTitle}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{HEALTH_COPY.secondProcessDetail}</p>
              </div>
              <span aria-hidden="true" />
            </li>
          ) : null}
          {problems.map((check) => (
            <ProblemRow key={check.key} check={check} t={t} can={can} hidden={hidden} />
          ))}
        </ul>
      ) : null}

      {notes.length ? (
        <div className={cn('mt-4', (problems.length || secondProcess) && 'border-t border-border/70 pt-4')}>
          <p className="text-sm font-semibold text-foreground">
            {HEALTH_COPY.notes} <span className="font-normal tabular-nums text-muted-foreground">({notes.length})</span>
          </p>
          <ul id={notesId} className="mt-2 space-y-1.5" aria-label="Notes">
            {shownNotes.map((check) => (
              <NoteRow key={check.key} check={check} t={t} can={can} />
            ))}
          </ul>
          {extraNotes > 0 ? (
            <button
              type="button"
              aria-expanded={allNotes}
              aria-controls={notesId}
              onClick={() => setAllNotes((v) => !v)}
              className="mt-2 inline-flex min-h-6 items-center rounded-sm text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {allNotes ? 'Show fewer notes' : `Show ${extraNotes} more ${extraNotes === 1 ? 'note' : 'notes'}`}
            </button>
          ) : null}
        </div>
      ) : null}

      {unknowns.length ? (
        <p className="mt-4 text-sm text-muted-foreground" data-testid="health-not-measured">
          {HEALTH_COPY.notMeasured}:{' '}
          {unknowns.map((u) => `${UNKNOWN_LABELS[u.id] ?? u.id} (${reasonClause(u.reason)})`).join('; ')}.
        </p>
      ) : null}
    </Panel>
  );
}
