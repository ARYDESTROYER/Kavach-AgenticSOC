/**
 * Progress in the run log (Round 20 CHATUI D39, SPEC 6.7, A50): a running step carrying
 * `step.progress` (today the exact case and usage aggregates) draws its words unchanged
 * and a 2px bar at most 240px wide; a step without it, every log tool step in the golden
 * fixture among them, draws neither.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import golden from '../../blocks/__fixtures__/record-kind.golden.json';
import { RunLogList, progressLine, type RunLogStep } from '../RunLog';

const running = (tool: string, extra: Partial<RunLogStep> = {}): RunLogStep => ({
  index: 1,
  kind: 'tool',
  tool,
  label: 'Counted cases',
  params: {},
  group: null,
  status: 'running',
  result: null,
  ...extra,
});

describe('run log progress (A50)', () => {
  it('draws the words and a bar at most 240px wide for a step that reports progress', () => {
    render(<RunLogList id="log" live steps={[running('case_stats', { progress: { done: 42000, total: 118402, unit: 'cases' } })]} />);
    const block = screen.getByTestId('run-log-progress');
    expect(block).toHaveTextContent(progressLine({ done: 42000, total: 118402, unit: 'cases' }));
    expect(block).toHaveTextContent(/^Counted 42,000 of 118,402 cases…/);
    const bar = screen.getByTestId('run-log-progress-bar');
    expect(bar).toHaveClass('h-0.5', 'max-w-60');
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    const fill = bar.firstElementChild as HTMLElement;
    expect(fill).toHaveClass('bg-primary');
    expect(Number.parseFloat(fill.style.width)).toBeCloseTo((42000 / 118402) * 100, 3);
  });

  it('keeps the words and draws no track for a count without a total (review C5)', () => {
    render(<RunLogList id="log" live steps={[running('usage_stats', { progress: { done: 12, unit: 'rows' } })]} />);
    expect(screen.getByTestId('run-log-progress')).toHaveTextContent('Counted 12 rows…');
    // An empty track would read as 0% done: no bar the backend did not send.
    expect(screen.queryByTestId('run-log-progress-bar')).toBeNull();
  });

  it.each(Object.keys(golden.step_params))('draws no progress for the log tool %s', (tool) => {
    const params = (golden.step_params as Record<string, Record<string, string>>)[tool];
    render(<RunLogList id="log" live steps={[running(tool, { label: 'Searched logs', params })]} />);
    expect(screen.queryByTestId('run-log-progress')).toBeNull();
    expect(screen.queryByTestId('run-log-progress-bar')).toBeNull();
  });

  it('draws no progress once the step ended', () => {
    render(
      <RunLogList
        id="log"
        steps={[running('case_stats', { status: 'ok', progress: { done: 1, total: 2, unit: 'cases' } })]}
      />,
    );
    expect(screen.queryByTestId('run-log-progress')).toBeNull();
  });
});
