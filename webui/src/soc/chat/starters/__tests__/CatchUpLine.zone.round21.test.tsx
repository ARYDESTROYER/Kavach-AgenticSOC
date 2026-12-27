/**
 * Round 21 (UIG2-D4, SPEC 5.10): the catch-up line names the operator zone after a clock label,
 * "Since 09:12 (Europe/London): ...", counts the suffix against the 160-character budget and
 * drops clauses from the end as the server does, keeping at least one.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

import type { ChatCatchUp } from '@/lib/types';
import { CATCHUP_LINE_MAX_CHARS, CatchUpLine, catchUpZoneSuffix, clausesWithinBudget } from '../CatchUpLine';
import { CATCH_UP, NEW_CASES, SILENT_SOURCE } from './fixtures';

function lineText(testId = 'catch-up-line'): string {
  return screen.getByTestId(testId).textContent ?? '';
}

describe('CatchUpLine zone', () => {
  it('a clock label names the operator zone in parentheses', () => {
    render(<CatchUpLine catchUp={CATCH_UP} zone="UTC" onSend={vi.fn()} />);
    expect(lineText()).toBe('Since 09:12 (UTC): 5 new cases (2 critical) and Wazuh quiet for 3 hours.');
    expect(catchUpZoneSuffix('yesterday 18:40', 'Europe/London')).toBe(' (Europe/London)');
    expect(catchUpZoneSuffix('Mon 18:40', 'UTC')).toBe(' (UTC)');
  });

  it('a date label names no zone', () => {
    render(<CatchUpLine catchUp={{ ...CATCH_UP, since_label: '12 Oct' }} zone="Europe/London" onSend={vi.fn()} />);
    expect(lineText()).toBe('Since 12 Oct: 5 new cases (2 critical) and Wazuh quiet for 3 hours.');
    expect(catchUpZoneSuffix('12 Oct', 'UTC')).toBe('');
  });

  it('no zone given, no suffix', () => {
    render(<CatchUpLine catchUp={CATCH_UP} onSend={vi.fn()} />);
    expect(lineText()).toBe('Since 09:12: 5 new cases (2 critical) and Wazuh quiet for 3 hours.');
    expect(catchUpZoneSuffix('09:12', null)).toBe('');
    expect(catchUpZoneSuffix('09:12', '')).toBe('');
  });

  it('the thread line names it too', () => {
    render(<CatchUpLine catchUp={CATCH_UP} zone="Europe/London" variant="thread" onSend={vi.fn()} onHide={vi.fn()} />);
    expect(lineText('thread-catch-up-line')).toBe(
      'Since 09:12 (Europe/London): 5 new cases (2 critical) and Wazuh quiet for 3 hours.',
    );
  });

  it('a 32-character zone drops clauses from the end until the line is at most 160 characters, keeping at least one', () => {
    const zone = 'America/Argentina/ComodRivadavia';
    expect(zone).toHaveLength(32);
    // Four 40-character clauses: more than the line holds once the suffix is counted.
    const clause = (n: number) => ({ text: `${'x'.repeat(38)} ${n}`, starter: n % 2 ? NEW_CASES : SILENT_SOURCE });
    const catchUp: ChatCatchUp = {
      since: CATCH_UP.since,
      since_label: 'yesterday 18:40',
      clauses: [clause(1), clause(2), clause(3), clause(4)],
    };
    render(<CatchUpLine catchUp={catchUp} zone={zone} onSend={vi.fn()} />);
    const text = lineText();
    expect(text.startsWith(`Since yesterday 18:40 (${zone}): `)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(CATCHUP_LINE_MAX_CHARS);
    const kept = within(screen.getByTestId('catch-up-line')).getAllByRole('button');
    expect(kept.length).toBeGreaterThanOrEqual(1);
    expect(kept.length).toBeLessThan(4);
    // Dropped from the end: the kept clauses are the first ones, in order.
    expect(kept.map((b) => b.textContent)).toEqual(catchUp.clauses.slice(0, kept.length).map((c) => c.text));

    // One clause always stays, even when it alone runs over.
    const lead = `Since yesterday 18:40 (${zone}): `;
    const long = [{ text: 'y'.repeat(140) }, { text: 'z' }];
    expect(clausesWithinBudget(lead, long)).toEqual([long[0]]);
  });
});
