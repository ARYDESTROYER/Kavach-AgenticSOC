/**
 * The Summary's "Response" module (Round 18; the Round 17 Next step before it): the
 * runbook run on the case as a strip of step cells grouped by phase, then, while the case is
 * open, its next required step with "Open step".
 *
 * Each cell is one step in reading order, every cell the same width (a phase of one step is
 * never drawn wider than a step), phases spaced apart, filled by its state: done is filled,
 * not applicable is hatched, blocked is outlined in the critical colour, waiting for
 * approval is dashed, in progress is half filled and to do is an outline at 3:1 against the
 * panel; the next step is ringed. Each phase group carries its name at 12px, shortened with
 * the full name in its title when the group is too narrow for it. Past {@link CELLS_MAX}
 * steps each phase is one progress bar. The
 * strip is one `role="img"` with the whole reading, and a visually hidden list says each
 * phase in words (never colour alone).
 *
 * The rules are the Response tab's (`soc/runbooks/run/model.ts`: `numberedSteps`,
 * `phaseCounts`, `nextStep`), so the strip, the card and chat agree. Runbook text is
 * Published operator text and run data is text (#9). Nothing here changes the case (#3).
 */
import * as React from 'react';

import type { RunbookRun } from '@/lib/types-runbooks';
import { cn } from '@/lib/cn';

import { useElementWidth } from '@/soc/hooks/useElementWidth';

import { nextStep, numberedSteps, phaseCounts, phaseTabName, runProgress, type NumberedStep } from '@/soc/runbooks/run/model';
import { PHASE_LABEL } from '@/soc/runbooks/shared/labels';

import { HATCH_MUTED, SrList, TRACK } from './parts';
import { SummaryLink, SummaryModule } from './SummaryModule';

/** Past this many steps each phase draws as one bar instead of one cell per step. */
export const CELLS_MAX = 30;

/** A cell's look by the step's display status. */
function cellClass(item: NumberedStep): string {
  switch (item.display) {
    case 'done':
      return 'bg-success';
    case 'not_applicable':
      return 'border border-border-strong bg-muted';
    case 'blocked':
      return 'border-2 border-critical bg-transparent';
    case 'waiting':
      return 'border border-dashed border-border-strong bg-warning/25';
    case 'in_progress':
      return 'border border-primary bg-transparent';
    default:
      return 'border border-border-strong bg-transparent';
  }
}

/** A phase name that fits a narrow group (the full name stays its title). */
const PHASE_SHORT: Readonly<Record<string, string>> = {
  triage: 'Triage',
  investigate: 'Invest.',
  contain: 'Contain',
  eradicate: 'Erad.',
  recover: 'Recov.',
  close: 'Close',
};

/** About how wide a 12px label is, in pixels per character (Inter, medium). */
const CHAR_PX = 6.6;

/** The words a phase group shows at `width` pixels: its name, a short form ("Invest."), three letters ("Rec."), or its initial. */
export function phaseLabelFor(phase: string, width: number | null): string {
  const full = PHASE_LABEL[phase as keyof typeof PHASE_LABEL] ?? phase;
  if (width === null || full.length * CHAR_PX <= width) return full;
  const short = PHASE_SHORT[phase] ?? full;
  if (short.length * CHAR_PX <= width) return short;
  const three = `${full.slice(0, 3)}.`;
  if (three.length * CHAR_PX <= width) return three;
  return full.slice(0, 1);
}

const STATUS_WORDS: Record<string, string> = {
  done: 'done',
  not_applicable: 'not applicable',
  blocked: 'blocked',
  waiting: 'waiting for approval',
  in_progress: 'in progress',
  todo: 'to do',
};

export interface ResponseModuleProps {
  run: RunbookRun;
  /** The case is open: the next step and "Open step" show. */
  open: boolean;
  /** Open the Response tab, on a step when one is named. */
  onOpenStep?: (stepId: string | null) => void;
  className?: string;
}

export function ResponseModule({ run, open, onOpenStep, className }: ResponseModuleProps) {
  const steps = numberedSteps(run);
  const phases = phaseCounts(run);
  const progress = runProgress(run);
  const next = open ? nextStep(run) : null;
  const total = progress.total;
  const finished = progress.done + progress.not_applicable;
  const title = (run.title || '').trim();
  const cells = total <= CELLS_MAX;
  const [stripEl, setStripEl] = React.useState<HTMLDivElement | null>(null);
  const stripWidth = useElementWidth(stripEl);
  // Every step cell has one width: the strip less the gaps, over the steps.
  const PHASE_GAP = 8;
  const CELL_GAP = 2;
  const stepWidth =
    stripWidth !== null && total > 0
      ? (stripWidth - PHASE_GAP * Math.max(0, phases.length - 1) - CELL_GAP * Math.max(0, total - phases.length)) / total
      : null;
  const name = `Runbook progress: ${progress.done.toLocaleString()} of ${total.toLocaleString()} steps done${
    progress.not_applicable ? `, ${progress.not_applicable.toLocaleString()} not applicable` : ''
  }. ${phases.map((p) => phaseTabName(p)).join('. ')}.${next ? ` Next: step ${next.number} in ${PHASE_LABEL[next.step.phase]}.` : ''}`;

  return (
    <SummaryModule
      id="response"
      title="Response"
      link={
        <SummaryLink onClick={onOpenStep ? () => onOpenStep(null) : undefined} shortcut="Alt+4" testId="summary-link-response">
          Open runbook
        </SummaryLink>
      }
      className={className}
    >
      {title ? (
        // Published runbook text: plain text, cut with the whole name in its title.
        <p className="-mt-1 mb-2 truncate text-xs text-muted-foreground" title={title} data-summary-value="quoted" data-testid="summary-response-runbook">
          {title}
        </p>
      ) : null}
      <p className="flex items-baseline gap-2" data-testid="summary-response-progress">
        <span className="text-2xl font-semibold tabular-nums text-foreground" data-summary-value="count">
          {finished.toLocaleString()}
        </span>
        <span className="text-sm text-muted-foreground" data-summary-value="count">
          of {total.toLocaleString()} steps finished
          {progress.blocked ? ` · ${progress.blocked.toLocaleString()} blocked` : ''}
          {progress.waiting ? ` · ${progress.waiting.toLocaleString()} waiting` : ''}
        </span>
      </p>

      <div
        ref={setStripEl}
        role="img"
        aria-label={name}
        data-summary-graphic=""
        data-testid="summary-response-strip"
        data-strip={cells ? 'cells' : 'bars'}
        className="mt-3 flex min-w-0 gap-2"
      >
        {phases.map((phase) => {
          const inPhase = steps.filter((s) => s.step.phase === phase.phase);
          const groupWidth =
            stepWidth !== null ? stepWidth * Math.max(1, phase.total) + CELL_GAP * Math.max(0, phase.total - 1) : null;
          const label = phaseLabelFor(phase.phase, groupWidth);
          return (
            // A group's width is its steps' (the flex weight), so every step cell is equal.
            <div key={phase.phase} className="min-w-0" style={{ flex: `${Math.max(1, phase.total)} 1 0%` }} data-phase={phase.phase}>
              {cells ? (
                <div className="flex gap-0.5">
                  {inPhase.map((item) => (
                    <span
                      key={item.step.id}
                      aria-hidden
                      data-step-state={item.display}
                      data-next={next?.step.id === item.step.id ? '' : undefined}
                      className={cn(
                        'relative h-5 min-w-1.5 flex-1 overflow-hidden rounded-sm',
                        cellClass(item),
                        next?.step.id === item.step.id && 'ring-2 ring-primary ring-offset-1 ring-offset-panel',
                      )}
                      style={item.display === 'not_applicable' ? { backgroundImage: HATCH_MUTED } : undefined}
                    >
                      {item.display === 'in_progress' ? <span className="absolute inset-y-0 left-0 w-1/2 bg-primary" /> : null}
                    </span>
                  ))}
                </div>
              ) : (
                <div className={cn('relative h-5 overflow-hidden rounded-sm', TRACK, 'rounded-sm')}>
                  <span
                    aria-hidden
                    className="absolute inset-y-0 left-0 bg-success"
                    style={{ width: `${phase.total ? ((phase.done + phase.na) / phase.total) * 100 : 0}%` }}
                  />
                </div>
              )}
              <p className="mt-1 truncate text-xs text-muted-foreground" title={PHASE_LABEL[phase.phase]} data-phase-label={label}>
                {label}
              </p>
            </div>
          );
        })}
      </div>
      <SrList
        label="Runbook steps by phase"
        items={phases.map((p) => {
          const words = steps
            .filter((s) => s.step.phase === p.phase)
            .map((s) => `step ${s.number} ${STATUS_WORDS[s.display] ?? s.display}`)
            .join(', ');
          return `${PHASE_LABEL[p.phase]}: ${words}`;
        })}
      />

      {next ? (
        <div className="mt-4 border-t border-border/60 pt-3" data-testid="summary-next-step">
          <div className="flex min-w-0 items-baseline justify-between gap-3">
            <p className="text-xs text-muted-foreground tabular-nums" data-summary-value="count">
              Next step · {PHASE_LABEL[next.step.phase]} · Step {next.number.toLocaleString()} of {total.toLocaleString()}
            </p>
            {onOpenStep ? (
              <SummaryLink onClick={() => onOpenStep(next.step.id)} testId="summary-open-step">
                Open step
              </SummaryLink>
            ) : null}
          </div>
          {/* UNTRUSTED step title: plain text. */}
          <p
            className="mt-1 line-clamp-2 text-sm font-medium text-foreground"
            title={next.step.title}
            data-summary-value="quoted"
            data-testid="summary-next-step-title"
          >
            {next.step.title}
          </p>
        </div>
      ) : null}
    </SummaryModule>
  );
}

export default ResponseModule;
