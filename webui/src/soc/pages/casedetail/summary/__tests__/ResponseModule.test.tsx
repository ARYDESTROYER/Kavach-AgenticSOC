/**
 * The Summary's Response strip (Round 18 review, A11Y-4): a phase name is shown whole or in
 * its short form ("Invest.", "Recov."), never as a lone letter or a cut word ("R", "Con.");
 * when even the short form does not fit a group, the strip draws one row per phase with the
 * whole name first. A one-line key names the cell states the run shows, and a skipped step
 * is hatched in the full muted ink (3:1 on the panel), so it never reads as an open one.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

import type { RunbookRun } from '@/lib/types-runbooks';

import { HATCH_MUTED } from '../parts';
import { ResponseModule } from '../ResponseModule';

/** The strip's measured width, per test (ResizeObserver does not run in jsdom). */
let measured: number | null = null;
vi.mock('@/soc/hooks/useElementWidth', () => ({ useElementWidth: () => measured }));

/** Seven steps over five phases, as the Demo's account-compromise runbook has them. */
const RUN = {
  run_id: 'run-1',
  status: 'active',
  title: 'Account compromise',
  version: 2,
  attached_at: '2026-11-01T09:00:00Z',
  snapshot: {
    steps: [
      { id: 's1', phase: 'triage', title: 'Confirm the sign-in', kind: 'check', required: true },
      { id: 's2', phase: 'triage', title: 'Check the device', kind: 'check', required: true },
      { id: 's3', phase: 'investigate', title: 'Reputation of the IP', kind: 'lookup', required: true },
      { id: 's4', phase: 'investigate', title: 'Other sign-ins', kind: 'check', required: true },
      { id: 's5', phase: 'contain', title: 'Reset the password', kind: 'action', required: true },
      { id: 's6', phase: 'recover', title: 'Restore access', kind: 'action', required: true },
      { id: 's7', phase: 'close', title: 'Write the lesson', kind: 'check', required: true },
    ],
  },
  steps: { s1: { status: 'done' }, s2: { status: 'not_applicable' }, s3: { status: 'done' } },
} as unknown as RunbookRun;

function labels(): string[] {
  return Array.from(screen.getByTestId('summary-response-strip').querySelectorAll('[data-phase-label]')).map(
    (p) => p.textContent ?? '',
  );
}

describe('ResponseModule: readable phase names (A11Y-4)', () => {
  it('names every phase in full on a wide strip', () => {
    measured = 900;
    render(<ResponseModule run={RUN} open />);
    expect(screen.getByTestId('summary-response-strip')).toHaveAttribute('data-strip-layout', 'strip');
    expect(labels()).toEqual(['Triage', 'Investigate', 'Contain', 'Recover', 'Close and learn']);
  });

  it('shortens a narrow group to its short form, never to fewer letters', () => {
    // Two containment steps, one recovery step: about 43px a step holds "Recov." and
    // "Close", not "Recover" or "Close and learn".
    const run = {
      ...RUN,
      snapshot: {
        steps: [
          ...RUN.snapshot.steps.slice(0, 5),
          { id: 's5b', phase: 'contain', title: 'Revoke the sessions', kind: 'action', required: true },
          ...RUN.snapshot.steps.slice(5),
        ],
      },
    } as unknown as RunbookRun;
    measured = 380;
    render(<ResponseModule run={run} open />);
    expect(screen.getByTestId('summary-response-strip')).toHaveAttribute('data-strip-layout', 'strip');
    const shown = labels();
    expect(shown).toEqual(['Triage', 'Investigate', 'Contain', 'Recov.', 'Close']);
    for (const label of shown) expect(['R', 'Rec.', 'Con.', 'C'], label).not.toContain(label);
  });

  it('draws one row per phase, the whole name first, when even a short form does not fit', () => {
    // A phone: about 22px a step, too narrow for "Recov." or "Contain".
    measured = 200;
    render(<ResponseModule run={RUN} open />);
    const strip = screen.getByTestId('summary-response-strip');
    expect(strip).toHaveAttribute('data-strip-layout', 'rows');
    expect(labels()).toEqual(['Triage', 'Investigate', 'Contain', 'Recover', 'Close and learn']);
    // Every step is still one cell, in its phase's row.
    const triage = strip.querySelector('[data-phase="triage"]') as HTMLElement;
    expect(triage.querySelectorAll('[data-step-state]')).toHaveLength(2);
    // Still one image with the whole reading.
    expect(strip).toHaveAttribute('role', 'img');
    expect(strip).toHaveAccessibleName(/^Runbook progress: 2 of 7 steps done, 1 not applicable\./);
  });

  it('keys the cell states the run shows, and hatches a skipped step in the full muted ink', () => {
    measured = 900;
    render(<ResponseModule run={RUN} open />);
    const key = screen.getByTestId('summary-response-key');
    expect(Array.from(key.querySelectorAll('[data-key-state]')).map((li) => li.textContent)).toEqual([
      'Done',
      'Not applicable',
      'To do',
      'Next',
    ]);
    // The hatch's stripes are the muted ink itself (4.5:1 as text), never a faint alpha.
    expect(HATCH_MUTED).toContain('hsl(var(--muted-foreground)) 0 1.5px');
    expect(HATCH_MUTED).not.toMatch(/muted-foreground\) \/ 0\./);
    const skipped = screen.getByTestId('summary-response-strip').querySelector('[data-step-state="not_applicable"]') as HTMLElement;
    expect(skipped.style.backgroundImage).toContain('repeating-linear-gradient');
    expect(skipped).toHaveAttribute('data-summary-hatch', '');
    // The next step is ringed, and keeps an outline under forced colours.
    const next = screen.getByTestId('summary-response-strip').querySelector('[data-next]') as HTMLElement;
    expect(next.className).toContain('forced-colors:outline');
    expect(within(screen.getByTestId('summary-next-step')).getByText('Other sign-ins')).toBeInTheDocument();
  });
});

describe('ResponseModule: the selection method chip (Round 21, R21-RBS 8.5, RBS-D22)', () => {
  const withReason = (attached_by: string, selection: Record<string, unknown> | null) =>
    ({
      ...RUN,
      attached_by,
      attached_reason: { tier: 3, matched: [], missed: [], tie: false, ...(selection ? { selection: { basis: 'after_verdict', ...selection } } : {}) },
    }) as unknown as RunbookRun;

  it('shows no chip for Rules or an older run', () => {
    measured = 640;
    const { rerender } = render(<ResponseModule run={withReason('rule', { method: 'rules', posture: 'guides_agent' })} open />);
    expect(screen.queryByTestId('summary-response-method')).not.toBeInTheDocument();
    rerender(<ResponseModule run={withReason('rule', null)} open />);
    expect(screen.queryByTestId('summary-response-method')).not.toBeInTheDocument();
  });

  it('names another method, or a pick for people only, beside the title', () => {
    measured = 640;
    const { rerender } = render(<ResponseModule run={withReason('rule', { method: 'scored', posture: 'guides_agent' })} open />);
    expect(screen.getByTestId('summary-response-method')).toHaveTextContent('Weighted score');
    expect(screen.getByTestId('summary-response-runbook')).toHaveTextContent('Account compromise');
    rerender(<ResponseModule run={withReason('rule', { method: 'ai_shortlist', posture: 'guides_agent' })} open />);
    expect(screen.getByTestId('summary-response-method')).toHaveTextContent('AI picks');
    rerender(<ResponseModule run={withReason('rule', { method: 'scored', posture: 'people_only' })} open />);
    expect(screen.getByTestId('summary-response-method')).toHaveTextContent('For people only');
  });

  it('tells a screen reader what the chip is about (review RBS-X16)', () => {
    measured = 640;
    const { rerender } = render(<ResponseModule run={withReason('rule', { method: 'scored', posture: 'guides_agent' })} open />);
    expect(screen.getByTestId('summary-response-method').textContent).toBe('Chosen by Weighted score');
    rerender(<ResponseModule run={withReason('rule', { method: 'scored', posture: 'people_only' })} open />);
    expect(screen.getByTestId('summary-response-method').textContent).toBe('Attached For people only');
  });

  it('shows no chip on a run a person started', () => {
    measured = 640;
    render(<ResponseModule run={withReason('person', { method: 'scored', posture: 'guides_agent' })} open />);
    expect(screen.queryByTestId('summary-response-method')).not.toBeInTheDocument();
  });
});
