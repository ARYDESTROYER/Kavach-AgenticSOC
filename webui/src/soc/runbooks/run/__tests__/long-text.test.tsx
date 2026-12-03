/**
 * Long runbook text in a run (Round 17: a step's instructions hold 20,000 characters and
 * its focus line 3,000). Opened in the run panel, instructions longer than about twelve
 * lines are clamped behind "Show all instructions"; the Next step card's focus line shows
 * three lines and "Show more". Each disclosure says whether it is open (`aria-expanded`),
 * names what it opens (`aria-controls`), keeps the whole text in the DOM, and appears only
 * when the clamp hides something. jsdom lays nothing out, so the heights are stubbed.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

import type { RunbookStep } from '@/lib/types-runbooks';

import {
  ClampedFocusLine,
  FOCUS_SHOW_LESS,
  FOCUS_SHOW_MORE,
  INSTRUCTIONS_SHOW_ALL,
  INSTRUCTIONS_SHOW_LESS,
  StepInstructions,
} from '../StepParts';

expect.extend(toHaveNoViolations);

/** Report the clamped element of `kind` as taller than its clamp (or as fitting). */
function heights(kind: 'instructions' | 'focus', { fits = false } = {}) {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return this.getAttribute('data-clamp-body') === kind ? (fits ? 100 : 900) : 0;
  });
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
    return this.getAttribute('data-clamp-body') === kind ? 100 : 0;
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

const LONG = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}: compare the source with the baseline.`).join('\n\n');

function step(over: Partial<RunbookStep> = {}): RunbookStep {
  return {
    id: 's1',
    phase: 'triage',
    kind: 'check',
    title: 'Is it real?',
    instructions: '',
    focus: null,
    escalate_if: null,
    benign_if: null,
    required: true,
    evidence: 'note',
    owner_role: null,
    approval_role: null,
    target_minutes: null,
    lookup: null,
    options: [],
    react: null,
    d3fend: null,
    ...over,
  } as RunbookStep;
}

describe('a step’s long instructions', () => {
  it('show about twelve lines, then "Show all instructions" opens the rest', async () => {
    heights('instructions');
    const { container } = render(<StepInstructions text={LONG} />);
    const body = container.querySelector('[data-clamp-body="instructions"]') as HTMLElement;
    expect(body).toHaveClass('max-h-60', 'overflow-hidden');
    // Every paragraph is in the DOM, so a screen reader reads all of it.
    expect(body).toHaveTextContent('Paragraph 40');
    const toggle = screen.getByRole('button', { name: INSTRUCTIONS_SHOW_ALL });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', body.id);
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: INSTRUCTIONS_SHOW_LESS })).toHaveAttribute('aria-expanded', 'true');
    expect(body).not.toHaveClass('max-h-60');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('offers no disclosure when the instructions fit', () => {
    heights('instructions', { fits: true });
    render(<StepInstructions text="Ask the owner." />);
    expect(screen.queryByRole('button', { name: INSTRUCTIONS_SHOW_ALL })).toBeNull();
  });

  it('closes again for another step’s text', () => {
    heights('instructions');
    const { rerender } = render(<StepInstructions text={LONG} />);
    fireEvent.click(screen.getByRole('button', { name: INSTRUCTIONS_SHOW_ALL }));
    rerender(<StepInstructions text={`${LONG}\n\nOne more paragraph.`} />);
    expect(screen.getByRole('button', { name: INSTRUCTIONS_SHOW_ALL })).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('the Next step card’s long focus line', () => {
  it('shows three lines, then "Show more" opens the whole line', async () => {
    heights('focus');
    const focus = 'the source address, '.repeat(150).trim();
    const { container } = render(<ClampedFocusLine step={step({ focus })} />);
    const line = container.querySelector('[data-clamp-body="focus"]') as HTMLElement;
    expect(line).toHaveClass('line-clamp-3');
    expect(line).toHaveTextContent(focus);
    const toggle = screen.getByRole('button', { name: FOCUS_SHOW_MORE });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', line.id);
    fireEvent.click(toggle);
    expect(line).not.toHaveClass('line-clamp-3');
    expect(screen.getByRole('button', { name: FOCUS_SHOW_LESS })).toHaveAttribute('aria-expanded', 'true');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('keeps a short focus line as one line with no disclosure, and shows nothing without one', () => {
    heights('focus', { fits: true });
    const { unmount } = render(<ClampedFocusLine step={step({ focus: 'the source IP.' })} />);
    expect(screen.getByText('the source IP.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: FOCUS_SHOW_MORE })).toBeNull();
    unmount();
    const { container } = render(<ClampedFocusLine step={step()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps the toggle once reached, so focus never loses it when the line comes to fit', () => {
    heights('focus');
    const focus = 'the source address, '.repeat(150).trim();
    const { container } = render(<ClampedFocusLine step={step({ focus })} />);
    const toggle = screen.getByRole('button', { name: FOCUS_SHOW_MORE });
    fireEvent.focus(toggle);
    fireEvent.click(toggle);
    vi.restoreAllMocks();
    heights('focus', { fits: true });
    fireEvent.click(screen.getByRole('button', { name: FOCUS_SHOW_LESS }));
    expect(screen.getByRole('button', { name: FOCUS_SHOW_MORE })).toBeInTheDocument();
    expect(container.querySelector('[data-clamp-body="focus"]')).toHaveClass('line-clamp-3');
  });
});

describe('the run panel uses the clamps', () => {
  it('opens a step with clamped instructions and pins a clamped focus line on the card', () => {
    const row = readFileSync(path.resolve(__dirname, '../StepRow.tsx'), 'utf8');
    const card = readFileSync(path.resolve(__dirname, '../NextStepCard.tsx'), 'utf8');
    expect(row).toMatch(/<StepInstructions text=\{step\.instructions\} \/>/);
    expect(row).not.toMatch(/<Markdown text=\{step\.instructions\}/);
    expect(card).toMatch(/<ClampedFocusLine step=\{step\} className="mt-1" \/>/);
  });
});
