/**
 * The Summary's "Response" module (Round 18; the Round 17 Next step before it): the
 * runbook run on the case as a strip of step cells grouped by phase, then, while the case is
 * open, its next required step with "Open step".
 *
 * Each cell is one step in reading order, every cell the same width (a phase of one step is
 * never drawn wider than a step), phases spaced apart, filled by its state: done is filled,
 * not applicable is hatched, blocked is outlined in the critical colour, waiting for
 * approval is dashed, in progress is half filled and to do is an outline at 3:1 against the
 * panel; the next step is ringed. Each phase group carries its name at 12px, or its short
 * form ("Invest.", "Recov.") when the group is too narrow for it; never fewer letters. When
 * even a short form does not fit (a one-step phase on a phone), the strip turns into one
 * row per phase with the whole name before its cells. Past {@link CELLS_MAX} steps each
 * phase is one progress bar. A one-line key under the strip names the cell states the run
 * shows. The strip is one `role="img"` with the whole reading, and a visually hidden list
 * says each phase in words (never colour alone).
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
import { PEOPLE_ONLY_CHIP, selectionOfReason, summaryChip } from '@/soc/runbooks/selection/case-line';

import { HATCH_MUTED, SrList, TRACK } from './parts';
import { SummaryLink, SummaryModule } from './SummaryModule';

/** Past this many steps each phase draws as one bar instead of one cell per step. */
export const CELLS_MAX = 30;

/** A cell's look by the step's display status. */
function cellClass(item: NumberedStep): string {
  return stateClass(item.display);
}

/** A cell's look by a display status (the strip's cells and the key's swatches). */
function stateClass(display: string): string {
  switch (display) {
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

/**
 * The words a phase group shows at `width` pixels: its name, else its short form
 * ("Invest.", "Recov."), else null: the group is too narrow for a readable name, and the
 * strip draws one row per phase instead. Never a lone letter or a cut word ("R", "Con.").
 */
export function phaseLabelFor(phase: string, width: number | null): string | null {
  const full = PHASE_LABEL[phase as keyof typeof PHASE_LABEL] ?? phase;
  if (width === null || full.length * CHAR_PX <= width) return full;
  const short = PHASE_SHORT[phase] ?? full;
  if (short.length * CHAR_PX <= width) return short;
  return null;
}

/** The cell states the key names, in its order, with their words. */
const KEY_ORDER = ['done', 'in_progress', 'waiting', 'blocked', 'not_applicable', 'todo'] as const;

type KeyState = (typeof KEY_ORDER)[number] | 'next';

/** The key's words for each cell state. */
const KEY_WORDS: Readonly<Record<KeyState, string>> = {
  done: 'Done',
  in_progress: 'In progress',
  waiting: 'Waiting',
  blocked: 'Blocked',
  not_applicable: 'Not applicable',
  todo: 'To do',
  next: 'Next',
};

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
  // Round 21 (R21-RBS 8.5, RBS-D22): the method chip, only for a run another method chose or
  // one attached for people only; Rules and older runs show none.
  const chip = run.attached_by === 'rule' ? summaryChip(selectionOfReason(run.attached_reason)) : null;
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
  // Every phase's name, or its short form; when even that does not fit one group, rows.
  const labels = new Map<string, string>();
  let fits = true;
  for (const phase of phases) {
    const groupWidth = stepWidth !== null ? stepWidth * Math.max(1, phase.total) + CELL_GAP * Math.max(0, phase.total - 1) : null;
    const label = phaseLabelFor(phase.phase, groupWidth);
    if (label === null) fits = false;
    else labels.set(phase.phase, label);
  }
  const layout: 'strip' | 'rows' = fits ? 'strip' : 'rows';
  // The key names only the states this run shows, and "Next" when there is a next step.
  const shown = new Set(steps.map((item) => item.display as string));
  const keyStates: KeyState[] = [...KEY_ORDER.filter((state) => shown.has(state)), ...(next ? (['next'] as const) : [])];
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
        <p className="-mt-1 mb-2 flex min-w-0 items-center gap-2" data-testid="summary-response-runbook-row">
          {/* Published runbook text: plain text, cut with the whole name in its title. */}
          <span className="min-w-0 truncate text-xs text-muted-foreground" title={title} data-summary-value="quoted" data-testid="summary-response-runbook">
            {title}
          </span>
          {chip ? (
            <span
              className="shrink-0 rounded-sm border border-border px-1.5 py-0.5 text-xs leading-none text-foreground"
              data-testid="summary-response-method"
            >
              {/* A screen reader hears what the chip is about (review RBS-X16). */}
              <span className="sr-only">{chip === PEOPLE_ONLY_CHIP ? 'Attached ' : 'Chosen by '}</span>
              {chip}
            </span>
          ) : null}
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
        data-strip-layout={layout}
        className={cn('mt-3 flex min-w-0', layout === 'rows' ? 'flex-col gap-1.5' : 'gap-2')}
      >
        {phases.map((phase) => {
          const inPhase = steps.filter((s) => s.step.phase === phase.phase);
          const label = labels.get(phase.phase) ?? PHASE_LABEL[phase.phase];
          const body = cells ? (
            <div className={cn('flex gap-0.5', layout === 'rows' && 'flex-wrap')}>
              {inPhase.map((item) => {
                const isNext = next?.step.id === item.step.id;
                return (
                  <span
                    key={item.step.id}
                    aria-hidden
                    data-step-state={item.display}
                    data-next={isNext ? '' : undefined}
                    data-summary-fill={item.display === 'done' ? '' : undefined}
                    data-summary-hatch={item.display === 'not_applicable' ? '' : undefined}
                    className={cn(
                      'relative h-5 overflow-hidden rounded-sm',
                      // On the strip every cell shares the group's width; in rows each is a square.
                      layout === 'rows' ? 'w-5 shrink-0' : 'min-w-1.5 flex-1',
                      cellClass(item),
                      isNext &&
                        'ring-2 ring-primary ring-offset-1 ring-offset-panel forced-colors:outline forced-colors:outline-2 forced-colors:outline-offset-1',
                    )}
                    style={item.display === 'not_applicable' ? { backgroundImage: HATCH_MUTED } : undefined}
                  >
                    {item.display === 'in_progress' ? (
                      <span data-summary-fill="accent" className="absolute inset-y-0 left-0 w-1/2 bg-primary" />
                    ) : null}
                  </span>
                );
              })}
            </div>
          ) : (
            <div className={cn('relative h-5 overflow-hidden rounded-sm', TRACK, 'rounded-sm', layout === 'rows' && 'min-w-0 flex-1')}>
              <span
                aria-hidden
                data-summary-fill=""
                className="absolute inset-y-0 left-0 bg-success"
                style={{ width: `${phase.total ? ((phase.done + phase.na) / phase.total) * 100 : 0}%` }}
              />
            </div>
          );
          return layout === 'rows' ? (
            // Too narrow for even the short names: one row per phase, the whole name first.
            <div key={phase.phase} className="flex min-w-0 items-start gap-3" data-phase={phase.phase}>
              <p className="w-24 shrink-0 pt-0.5 text-xs leading-4 text-muted-foreground" data-phase-label={PHASE_LABEL[phase.phase]}>
                {PHASE_LABEL[phase.phase]}
              </p>
              <div className="min-w-0 flex-1">{body}</div>
            </div>
          ) : (
            // A group's width is its steps' (the flex weight), so every step cell is equal.
            <div key={phase.phase} className="min-w-0" style={{ flex: `${Math.max(1, phase.total)} 1 0%` }} data-phase={phase.phase}>
              {body}
              <p className="mt-1 truncate text-xs text-muted-foreground" title={PHASE_LABEL[phase.phase]} data-phase-label={label}>
                {label}
              </p>
            </div>
          );
        })}
      </div>
      {cells && keyStates.length ? (
        // The cell states this run shows, in words (the strip's key; the hidden list below
        // says each step's state for assistive technology).
        <ul aria-hidden className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="summary-response-key">
          {keyStates.map((state) => (
            <li key={state} className="inline-flex items-center gap-1.5" data-key-state={state}>
              <span
                className={cn('relative size-3 shrink-0 overflow-hidden rounded', state === 'next' ? 'border border-border-strong ring-2 ring-primary ring-offset-1 ring-offset-panel' : stateClass(state))}
                style={state === 'not_applicable' ? { backgroundImage: HATCH_MUTED } : undefined}
                data-summary-fill={state === 'done' ? '' : undefined}
                data-summary-hatch={state === 'not_applicable' ? '' : undefined}
              >
                {state === 'in_progress' ? <span data-summary-fill="accent" className="absolute inset-y-0 left-0 w-1/2 bg-primary" /> : null}
              </span>
              {KEY_WORDS[state]}
            </li>
          ))}
        </ul>
      ) : null}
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
