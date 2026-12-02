/**
 * The runbook field counter (Round 17): the limit is a visually hidden hint the control is
 * described by, and the count is announced politely only from nine tenths of the limit,
 * only once typing stops, and when over. Fake timers drive the pause.
 */
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

import { TooltipProvider } from '@/ui/tooltip';

import {
  COUNTER_ANNOUNCE_DELAY_MS,
  Counter,
  counterAnnouncement,
  counterHintId,
  counterHintText,
} from '../Counter';
import { DetailsForm } from '../DetailsForm';
import { StepForm } from '../StepForm';
import { makeDefinition } from './fixtures';

expect.extend(toHaveNoViolations);

function Typed({ max, initial = '' }: { max: number; initial?: string }) {
  const [value, setValue] = React.useState(initial);
  return (
    <div>
      <label htmlFor="field">Summary</label>
      <Counter value={value} max={max} controlId="field" />
      <textarea id="field" aria-describedby={counterHintId('field')} value={value} onChange={(e) => setValue(e.target.value)} />
    </div>
  );
}

function spoken(): string {
  return document.querySelector('[data-counter-announcement]')?.textContent ?? '';
}

describe('Counter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('names its limit in a hidden hint the control is described by', () => {
    render(<Typed max={2_800} />);
    const field = screen.getByLabelText('Summary');
    expect(field).toHaveAccessibleDescription('Up to 2,800 characters.');
    const hint = document.getElementById(counterHintId('field'));
    expect(hint).toHaveClass('sr-only');
    expect(counterHintText(2_800)).toBe('Up to 2,800 characters.');
  });

  it('says nothing below nine tenths of the limit, however long the pause', () => {
    render(<Typed max={100} />);
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'x'.repeat(89) } });
    act(() => {
      vi.advanceTimersByTime(COUNTER_ANNOUNCE_DELAY_MS * 5);
    });
    expect(spoken()).toBe('');
    expect(counterAnnouncement(89, 100)).toBe('');
  });

  it('announces the count from nine tenths, only once typing stops', () => {
    render(<Typed max={100} />);
    const field = screen.getByLabelText('Summary');
    fireEvent.change(field, { target: { value: 'x'.repeat(90) } });
    act(() => {
      vi.advanceTimersByTime(COUNTER_ANNOUNCE_DELAY_MS - 100);
    });
    // Still typing: another key resets the pause, and nothing was said yet.
    fireEvent.change(field, { target: { value: 'x'.repeat(91) } });
    act(() => {
      vi.advanceTimersByTime(COUNTER_ANNOUNCE_DELAY_MS - 100);
    });
    expect(spoken()).toBe('');
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(spoken()).toBe('91 of 100 characters.');
    const live = document.querySelector('[data-counter-announcement]');
    expect(live).toHaveAttribute('aria-live', 'polite');
  });

  it('says when the text is over the limit', () => {
    render(<Typed max={100} />);
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'x'.repeat(120) } });
    act(() => {
      vi.advanceTimersByTime(COUNTER_ANNOUNCE_DELAY_MS);
    });
    expect(spoken()).toBe('Over the limit: 120 of 100 characters.');
    // Back under nine tenths, the announcement clears.
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'x'.repeat(10) } });
    act(() => {
      vi.advanceTimersByTime(COUNTER_ANNOUNCE_DELAY_MS);
    });
    expect(spoken()).toBe('');
  });

  it('announces nothing for the value a field opens with', () => {
    render(<Typed max={100} initial={'x'.repeat(150)} />);
    act(() => {
      vi.advanceTimersByTime(COUNTER_ANNOUNCE_DELAY_MS * 2);
    });
    expect(spoken()).toBe('');
  });
});

describe('the runbook forms wire the hint to each counted field', () => {
  it('describes every counted detail and step field by its limit', async () => {
    const defn = makeDefinition();
    const { unmount, container } = render(
      <TooltipProvider>
        <DetailsForm defn={defn} readOnly={false} isNew={false} issues={[]} onChange={vi.fn()} onTouch={vi.fn()} />
      </TooltipProvider>,
    );
    expect(screen.getByLabelText(/^Title/)).toHaveAccessibleDescription('Up to 120 characters.');
    expect(screen.getByLabelText(/^Summary/)).toHaveAccessibleDescription(
      expect.stringContaining('Up to 2,800 characters.'),
    );
    expect(screen.getByLabelText(/^Use when/)).toHaveAccessibleDescription(expect.stringContaining('Up to 5,000 characters.'));
    expect(screen.getByLabelText(/^Owner/)).toHaveAccessibleDescription(expect.stringContaining('Up to 1,200 characters.'));
    expect(await axe(container)).toHaveNoViolations();
    unmount();

    const check = defn.steps.find((s) => s.kind === 'check')!;
    render(
      <TooltipProvider>
        <StepForm defn={defn} step={check} number={1} readOnly={false} issues={[]} onChange={vi.fn()} onTouch={vi.fn()} canTest={false} testCases={[]} />
      </TooltipProvider>,
    );
    expect(screen.getByLabelText(/^Focus/)).toHaveAccessibleDescription(expect.stringContaining('Up to 3,000 characters.'));
    expect(screen.getByLabelText(/^Escalate if/)).toHaveAccessibleDescription('Up to 3,000 characters.');
    expect(screen.getByLabelText(/^Benign if/)).toHaveAccessibleDescription('Up to 3,000 characters.');
    expect(screen.getByLabelText(/^Instructions/)).toHaveAccessibleDescription(expect.stringContaining('Up to 20,000 characters.'));
  });
});
