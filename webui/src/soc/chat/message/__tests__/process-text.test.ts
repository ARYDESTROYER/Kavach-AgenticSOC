/**
 * The process line's words (Round 20 CHATUI D5, SPEC 5.4, A13): pure tests of the "what"
 * and the figures. The "what" names kinds of work from TOOL steps that ended `ok`, in run
 * order: two distinct labels, the second lowercased unless it starts with an acronym, and
 * " and more" (no number) when further labels exist.
 */
import { describe, expect, it } from 'vitest';

import { lowerFirst, metaLead, processFigures, processWhat } from '../process-text';
import type { RunLogStep } from '../RunLog';

type Step = Pick<RunLogStep, 'kind' | 'status' | 'label'>;
const tool = (label: string, status: RunLogStep['status'] = 'ok'): Step => ({ kind: 'tool', status, label });
const model = (label: string): Step => ({ kind: 'model', status: 'ok', label });

describe('processWhat (A13)', () => {
  it('names one kind of work as its label', () => {
    expect(processWhat([tool('Searched logs')])).toBe('Searched logs');
  });

  it('joins two distinct labels in run order, the second lowercased', () => {
    expect(processWhat([tool('Counted cases'), tool('Searched logs')])).toBe('Counted cases, searched logs');
    expect(processWhat([tool('Searched logs'), tool('Counted cases')])).toBe('Searched logs, counted cases');
  });

  it('keeps an acronym at the start of the second label', () => {
    expect(processWhat([tool('Searched logs'), tool('IP reputation')])).toBe('Searched logs, IP reputation');
    expect(processWhat([tool('Counted cases'), tool('MITRE technique lookup')])).toBe('Counted cases, MITRE technique lookup');
  });

  it('adds " and more" without a number when further distinct labels exist', () => {
    const steps = [tool('Counted cases'), tool('Searched logs'), tool('Read metrics'), tool('Looked up an IP')];
    const what = processWhat(steps);
    expect(what).toBe('Counted cases, searched logs and more');
    expect(what).not.toMatch(/\d/);
  });

  it('counts a repeated label once', () => {
    expect(processWhat([tool('Searched logs'), tool('Searched logs'), tool('Counted cases')])).toBe('Searched logs, counted cases');
    expect(processWhat([tool('Searched logs'), tool('Searched logs')])).toBe('Searched logs');
  });

  it('reads tool steps only: model steps never name the work', () => {
    expect(processWhat([model('Thinking'), tool('Counted cases'), model('Writing the answer')])).toBe('Counted cases');
  });

  it('reads only the steps that ended ok', () => {
    const steps = [tool('Searched logs', 'error'), tool('Counted cases', 'timeout'), tool('Read metrics', 'denied'), tool('Looked up an IP', 'ok')];
    expect(processWhat(steps)).toBe('Looked up an IP');
  });

  it('gives no "what" without a tool step that ended ok', () => {
    expect(processWhat([])).toBeNull();
    expect(processWhat([model('Thinking')])).toBeNull();
    expect(processWhat([tool('Searched logs', 'error')])).toBeNull();
    expect(processWhat([tool('   ')])).toBeNull();
  });
});

describe('lowerFirst', () => {
  it('lowercases the first letter of an ordinary label', () => {
    expect(lowerFirst('Counted cases')).toBe('counted cases');
  });
  it('leaves an acronym and an empty label alone', () => {
    expect(lowerFirst('DNS lookup')).toBe('DNS lookup');
    expect(lowerFirst('')).toBe('');
  });
});

describe('the figures (metaLead, unchanged words)', () => {
  const step = (index: number, extra: Partial<RunLogStep> = {}): RunLogStep => ({
    index,
    kind: 'tool',
    label: 'Searched logs',
    status: 'ok',
    result: { index, kind: 'tool', label: 'Searched logs', status: 'ok', duration_ms: 1200 } as RunLogStep['result'],
    ...extra,
  }) as RunLogStep;

  it('reads lookups and time as separate groups', () => {
    const steps = [step(1), step(2)];
    expect(metaLead(steps, null, null)).toBe('2 lookups · 2.4 s');
    expect(processFigures(steps, null)).toEqual(['2 lookups', '2.4 s']);
  });

  it('puts the outcome word first for a stopped turn', () => {
    expect(metaLead([step(1)], null, 'Stopped')).toBe('Stopped · 1 lookup · 1.2 s');
  });

  it('reads "Answered in" without lookups and nothing without either', () => {
    const usage = { latency_ms: 1100 } as Parameters<typeof metaLead>[1];
    expect(metaLead([], usage, null)).toBe('Answered in 1.1 s');
    expect(processFigures([], null)).toEqual([]);
  });
});
