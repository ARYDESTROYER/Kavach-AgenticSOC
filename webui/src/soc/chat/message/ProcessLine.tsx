/**
 * ProcessLine: the first line of every assistant turn (Round 20 CHATUI D5, D13, SPEC 5.3,
 * 5.4, 6.6). It is the SAME node from the first stream event to the settled answer, on the
 * column's start edge, led by the 24px assistant mark:
 *
 *   running   [mark: arc]  Working · 3 lookups ▾                5.1k tokens · $0.01 · simulated
 *   settled   [mark]       Counted cases, searched logs and more · 6 lookups · 4.1 s ▾
 *
 * While the turn runs it carries the live header unchanged (the state, the lookup count, the
 * running tokens and cost and, while text streams, "≈ N output tokens"); the mark takes the
 * form of the state (waiting: an hourglass; recovering and stopping: the arc on a neutral
 * tile). Once settled it names what the agent did (`process-text.ts`) and the figures; a
 * stopped, failed or partial turn leads with its outcome word. With steps it is the run log's
 * disclosure (`aria-expanded`, `aria-controls`); without, plain text. Each figure group stays
 * whole; the separators are drawn dots and the accessible name reads commas. On a narrow
 * column the running totals drop under the label, 32px in (where the label starts), at
 * 12/16.
 */
import * as React from 'react';
import { ChevronDown } from 'lucide-react';

import { cn } from '@/lib/cn';
import { focusRing } from '@/lib/ui-recipes';
import type { TurnUsage } from '@/lib/types';
import type { ChatLiveTurn } from '../useChatEngine';
import { AssistantMark, type AssistantMarkState } from './AssistantMark';
import { compactTokens, formatCost, lookupsLabel } from './format';
import type { TurnOutcomeWord } from './notice-copy';
import { processFigures, processWhat } from './process-text';
import type { RunLogStep } from './RunLog';

/** The live state sentence (words unchanged from the Round 13 run log header). */
export const LIVE_STATE = {
  working: 'Working',
  recovering: 'Connection lost. Checking whether the answer was saved',
  stopping: 'Stopping after the current step',
  waiting: 'Waiting for another answer to finish',
} as const;

/** What the running turn is doing, and the mark's form for it. */
export function liveState(live: ChatLiveTurn): { text: string; mark: AssistantMarkState } {
  if (live.connection === 'recovering') return { text: LIVE_STATE.recovering, mark: 'recovering' };
  if (live.stopping) return { text: LIVE_STATE.stopping, mark: 'stopping' };
  if (live.waiting) return { text: LIVE_STATE.waiting, mark: 'waiting' };
  return { text: LIVE_STATE.working, mark: 'working' };
}

/** The running totals: "1.2k tokens", "$0.002", "simulated", "≈ 310 output tokens". */
export function liveUsageGroups(live: ChatLiveTurn): string[] {
  const usage: string[] = [];
  if (live.usage) {
    const approx = live.usage.estimated ? '≈ ' : '';
    usage.push(`${approx}${compactTokens(live.usage.total_tokens)} tokens`);
    usage.push(`${approx}${formatCost(live.usage.cost)}`);
    if (live.usage.simulated) usage.push('simulated');
  }
  if (live.text) usage.push(`≈ ${compactTokens(Math.ceil(live.text.length / 4))} output tokens`);
  return usage;
}

/** A 3px drawn separator; the accessible name reads a comma instead. */
function Sep() {
  return (
    <>
      <span className="size-[3px] shrink-0 rounded-full bg-muted-foreground/70 forced-colors:bg-[CanvasText]" aria-hidden />
      <span className="sr-only">, </span>
    </>
  );
}

/** Figure groups, each whole, after the label: "· 3 lookups · 1.9 s". */
function Groups({ parts }: { parts: readonly string[] }) {
  return (
    <>
      {parts.map((part, index) => (
        <React.Fragment key={`${index}-${part}`}>
          <Sep />
          <span className="shrink-0 whitespace-nowrap tabular-nums" data-figure-group="">
            {part}
          </span>
        </React.Fragment>
      ))}
    </>
  );
}

export interface ProcessLineProps {
  /** The live turn while it runs (the header's state and totals), else null. */
  live: ChatLiveTurn | null;
  steps: readonly RunLogStep[];
  /** The settled turn's usage (the duration falls back to its latency). */
  usage?: TurnUsage | null;
  outcome?: TurnOutcomeWord | null;
  /** A product answer that read no SOC data: "Product help" is its "what". */
  productHelp?: boolean;
  /** The turn ended in an error (no saved answer). */
  failed?: boolean;
  /** The run log disclosure (absent when the turn has no steps or notes). */
  log?: { open: boolean; onToggle: () => void; controls: string } | null;
  className?: string;
}

export function ProcessLine({
  live,
  steps,
  usage = null,
  outcome = null,
  productHelp = false,
  failed = false,
  log = null,
  className,
}: ProcessLineProps) {
  const running = !!live;
  let markState: AssistantMarkState = 'rest';
  let label: React.ReactNode;
  // The disclosure's name: the groups read with commas (the drawn dots are decorative).
  let name: string[] = [];
  let usageGroups: string[] = [];
  if (live) {
    const state = liveState(live);
    markState = state.mark;
    const lookups = steps.filter((step) => step.kind === 'tool').length;
    label = (
      <>
        <span className="min-w-0 font-medium text-foreground" data-run-state="">
          {state.text}
        </span>
        {lookups ? <Groups parts={[lookupsLabel(lookups)]} /> : null}
      </>
    );
    usageGroups = liveUsageGroups(live);
    name = [state.text, ...(lookups ? [lookupsLabel(lookups)] : [])];
  } else {
    if (failed || outcome === 'Failed') markState = 'failed';
    else if (outcome === 'Stopped') markState = 'stopped';
    const what = productHelp ? 'Product help' : processWhat(steps);
    const figures = processFigures(steps, usage);
    const word = outcome ?? (failed ? 'Failed' : null);
    name = [word, what, ...figures].filter((part): part is string => !!part);
    const parts: React.ReactNode[] = [];
    if (word) {
      parts.push(
        <span key="w" className="shrink-0 font-medium text-foreground" data-testid="turn-outcome">
          {word}
        </span>,
      );
    }
    if (what) {
      if (parts.length) parts.push(<Sep key="s" />);
      parts.push(
        <span key="what" className="min-w-0 truncate font-medium text-foreground" data-testid="process-what">
          {what}
        </span>,
      );
    }
    label = (
      <>
        {parts}
        {figures.length ? (
          parts.length ? (
            <Groups parts={figures} />
          ) : (
            <>
              <span className="shrink-0 whitespace-nowrap tabular-nums" data-figure-group="">
                {figures[0]}
              </span>
              <Groups parts={figures.slice(1)} />
            </>
          )
        ) : null}
      </>
    );
  }

  const inner = (
    <span className="flex min-w-0 items-center gap-2" data-testid="run-log-progress-label">
      {label}
    </span>
  );
  const chevron = log ? (
    <ChevronDown
      className={cn('size-3.5 shrink-0 transition-transform duration-ui motion-reduce:transition-none', log.open && 'rotate-180')}
      aria-hidden
    />
  ) : null;

  return (
    <div
      className={cn('@container/process flex min-h-6 min-w-0 items-start gap-2 text-sm text-muted-foreground', className)}
      data-testid="process-line"
      data-process-state={running ? markState : outcome ? outcome.toLowerCase() : failed ? 'failed' : 'settled'}
    >
      <AssistantMark size={24} state={markState} />
      <div className="flex min-h-6 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5" data-testid="run-log-header-row">
        {log ? (
          <button
            type="button"
            className={cn('-mx-1 inline-flex min-h-6 min-w-0 max-w-full items-center gap-1.5 rounded-md px-1 text-left hover:text-foreground', focusRing)}
            aria-expanded={log.open}
            aria-controls={log.controls}
            aria-label={name.join(', ') || undefined}
            onClick={log.onToggle}
            data-testid={running ? 'run-log-header' : 'process-lead'}
          >
            {inner}
            {chevron}
          </button>
        ) : (
          <span className="inline-flex min-h-6 min-w-0 max-w-full items-center" data-testid={running ? 'run-log-header' : 'process-lead'}>
            {inner}
          </span>
        )}
        {running && usageGroups.length ? (
          <span
            className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 text-xs tabular-nums @[36rem]/process:text-sm"
            data-testid="run-log-usage"
          >
            {usageGroups.map((part, index) => (
              <React.Fragment key={`${index}-${part}`}>
                {index ? <Sep /> : null}
                <span className="whitespace-nowrap" data-figure-group="">
                  {part}
                </span>
              </React.Fragment>
            ))}
          </span>
        ) : null}
      </div>
    </div>
  );
}
