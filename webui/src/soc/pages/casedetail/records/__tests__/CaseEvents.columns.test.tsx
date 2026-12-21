/**
 * CaseEvents column widths (FXA1, acceptance gap events-table-message-column-cramped), on
 * the one event table since Round 19 (EVT SPEC 5.12).
 *
 * The Events table is a fixed layout: every column but Message declares its width and
 * Message takes the rest, never less than 220px (the table scrolls inside its own box
 * before it squeezes the message). jsdom has no layout, so this reads the declared widths
 * from the rendered column group: the case's six columns (time, source, role, level, rule,
 * message) fit the default 1440 layout's events pane (a 48.7rem container, 779px) with the
 * message at its minimum, so nothing scrolls there.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/soc/auth', () => ({
  useAuth: () => ({ hasPermission: () => true }),
}));

import type { CaseEventRow, CaseEventsPage } from '@/lib/types';
import { CaseEvents } from '../CaseEvents';

const ROW: CaseEventRow = {
  id: 'e1',
  ts: '2026-11-20T10:00:05+00:00',
  source_ip: '203.0.113.9',
  user: 'vpatel',
  host: 'web-1',
  rule: 'Impossible travel',
  severity: 'high',
  message: 'Impossible-travel sign-in: correlated activity for vpatel from two countries',
  _raw: {},
  index: 'logs-1',
  source_id: 'src-1',
  in_evidence: [],
};

const PAGE: CaseEventsPage = {
  case_id: 'case-1',
  available: true,
  reason: null,
  returned: 1,
  expected: 1,
  truncated: false,
  limit: 50,
  next_cursor: null,
  rows: [ROW],
};

describe('CaseEvents columns (FXA1, on the one event table)', () => {
  it('shows the case columns and keeps the message at least 220px inside the 1440 pane', async () => {
    render(<CaseEvents caseId="case-1" load={vi.fn(async () => PAGE)} />);
    await screen.findAllByTestId('event-row');
    const heads = Array.from(document.querySelectorAll('[data-testid="case-events"] thead th')).map((th) => th.textContent);
    expect(heads).toEqual([expect.stringMatching(/^Time \(/), 'Source', 'Kind', 'Level', 'Rule', 'Message']);
    const cols = Array.from(document.querySelectorAll('[data-testid="case-events"] colgroup col')) as HTMLElement[];
    const widths = cols.map((col) => col.style.width);
    // Round 20 (LOGS): Kind 100px fits "Undeclared"; the Rule column gives up 25px here.
    expect(widths.slice(0, 5)).toEqual(['104px', '132px', '100px', '96px', '127px']);
    // Message declares no width: it takes the rest, at least 220px.
    expect(widths[5]).toBe('');
    expect(cols[5].style.minWidth).toBe('220px');
    const table = document.querySelector('[data-testid="case-events"] table') as HTMLElement;
    const minWidth = Number.parseInt(table.style.minWidth, 10);
    expect(minWidth).toBe(104 + 132 + 100 + 96 + 127 + 220);
    expect(minWidth).toBeLessThanOrEqual(48.7 * 16);
  });
});
