/**
 * Round 19 (EVT review RC-04, R12, RC-08): case Evidence reads an event the way Logs does.
 * A row names its level on the source's own ceiling (a Wazuh 12 of 15 reads Critical, never
 * Low), the source shows its name rather than its id, and the case's entity offers
 * "Search in Logs" with its keyword condition over the last 7 days.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/auth', () => ({
  useAuth: () => ({ hasPermission: () => true }),
}));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      listSources: vi.fn(async () => ({ sources: [{ id: 'wz-1', source_type: 'wazuh', display_name: 'Wazuh Manager' }] })),
    },
  };
});

import type { CaseEventRow, CaseEventsPage } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { optsFromHash } from '@/soc/router';
import { SearchInLogs, searchInLogsHref } from '@/soc/components/logs/SearchInLogs';
import { resetSourceTypes } from '@/soc/components/logs/source-types';

import { CaseEvents } from '../CaseEvents';

const ROW: CaseEventRow = {
  id: 'e1',
  ts: '2026-11-20T10:00:05+00:00',
  host: 'web-1',
  rule: '5712',
  severity: 12,
  level: 'critical',
  scale_max: 15,
  message: 'sshd brute force',
  _raw: {},
  index: 'wazuh-alerts-1',
  source_id: 'wz-1',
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

describe('CaseEvents reads an event the way Logs does', () => {
  it("names the level on the source's ceiling and the source by its name", async () => {
    resetSourceTypes();
    render(
      <TooltipProvider>
        <CaseEvents caseId="case-1" load={vi.fn(async () => PAGE)} />
      </TooltipProvider>,
    );
    const [row] = await screen.findAllByTestId('event-row');
    expect(row).toHaveTextContent('Critical');
    expect(row).not.toHaveTextContent('Low');
    expect(row.querySelector('[title="Severity 12 on this source\'s 0 to 15 scale."]')).not.toBeNull();
    expect(await screen.findByText('Wazuh Manager')).toBeInTheDocument();
  });
});

describe('SearchInLogs', () => {
  it("opens Logs on the entity's keyword condition over the last 7 days", () => {
    render(<SearchInLogs type="ip" value="203.0.113.9" />);
    const link = screen.getByRole('link', { name: 'Search in Logs' });
    window.location.hash = link.getAttribute('href') ?? '';
    expect(optsFromHash()).toEqual({ q: '@ip:"203.0.113.9"', from: 'now-7d', to: 'now' });
    window.location.hash = '';
    expect(searchInLogsHref('file_hash', 'abc')).toContain('hash');
    expect(searchInLogsHref('rule', 'x')).toBeNull();
    expect(searchInLogsHref('ip', '')).toBeNull();
  });
});
