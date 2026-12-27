/**
 * The Leads tab (HUNT SPEC 6.2, 6.6): one tab stop with Up and Down between rows, Space
 * selects, Enter opens the lead sheet and Escape returns focus to the row, the grading keys
 * 1, 2 and 3 only inside the table (WCAG 2.1.4) with the live announcement, the same grades in
 * the selection bar, the filters, the 31 day bound, the "more leads" line and suppressions.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { api, grants } = vi.hoisted(() => ({
  api: {
    listHuntLeads: vi.fn(),
    gradeHuntLead: vi.fn(),
    listHuntSuppressions: vi.fn(),
    removeHuntSuppression: vi.fn(),
    getHuntReport: vi.fn(),
    getHuntReportRows: vi.fn(),
  },
  grants: { current: null as Set<string> | null },
}));

vi.mock('@/lib/api-hunts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-hunts')>();
  return { ...actual, ...api };
});
vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  const hasPermission = (resource: string, action: string) => grants.current === null || grants.current.has(`${resource}:${action}`);
  return { ...actual, useAuth: () => ({ hasPermission }), useOptionalAuth: () => ({ hasPermission, username: 'alice' }) };
});

import type { HuntLeadRow } from '@/lib/types-hunts';
import { TooltipProvider } from '@/ui/tooltip';

import { LeadsTab, gradedAnnouncement, leadsWindow } from '../LeadsTab';
import { leadsSample, reportSample, suppressionsSample } from './fixtures';

/** Five open lead rows from the sample report (the report the sheet reads). */
function rows(): HuntLeadRow[] {
  const r = reportSample();
  return (r.leads ?? []).slice(0, 5).map((l) => ({
    lead_id: l.lead_id,
    lead_key: l.lead_key,
    run_id: r.run_id,
    reviewed_date: r.reviewed_date,
    entity: l.entity,
    pair: l.pair ?? null,
    methods: l.methods,
    score_total: l.score?.total ?? 0,
    new: Boolean(l.new),
    review_sample: Boolean(l.review_sample),
    state: 'open' as const,
    grade: null,
    case_id: null,
    case_number: null,
    suppressed_until: null,
  })) as HuntLeadRow[];
}

function renderTab(props: Partial<React.ComponentProps<typeof LeadsTab>> = {}) {
  return render(
    <TooltipProvider>
      <LeadsTab demo={false} phone={false} zone="UTC" canReadSources leadFrame={null} {...props} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  grants.current = null;
  for (const fn of Object.values(api)) fn.mockReset();
  api.listHuntLeads.mockResolvedValue({ items: rows(), next: null, more_in_reports: 0 });
  api.listHuntSuppressions.mockResolvedValue({ items: [], active: 0, limit: 500 });
  api.getHuntReport.mockResolvedValue(reportSample());
  api.gradeHuntLead.mockImplementation(async (id: string, grade: string) => ({ ...rows().find((r) => r.lead_id === id), state: 'graded', grade }));
});

async function table() {
  await screen.findAllByTestId('hunt-lead-row');
  return screen.getAllByTestId('hunt-lead-row');
}

describe('keyboard (6.6)', () => {
  it('the table is one tab stop and Up and Down move between rows', async () => {
    renderTab();
    const list = await table();
    expect(list.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    act(() => list[0].focus());
    fireEvent.keyDown(list[0], { key: 'ArrowDown' });
    expect(list[1]).toHaveFocus();
    expect(list[1].tabIndex).toBe(0);
    fireEvent.keyDown(list[1], { key: 'End' });
    expect(list[4]).toHaveFocus();
    fireEvent.keyDown(list[4], { key: 'Home' });
    expect(list[0]).toHaveFocus();
  });

  it('Space selects, and 1 grades the selected rows Useful with one announcement', async () => {
    renderTab();
    const list = await table();
    act(() => list[0].focus());
    fireEvent.keyDown(list[0], { key: ' ' });
    fireEvent.keyDown(list[0], { key: 'ArrowDown' });
    fireEvent.keyDown(list[1], { key: ' ' });
    expect(screen.getByTestId('hunt-leads-selection')).toHaveTextContent('2 selected');
    fireEvent.keyDown(list[1], { key: '1' });
    await waitFor(() => expect(api.gradeHuntLead).toHaveBeenCalledTimes(2));
    expect(api.gradeHuntLead.mock.calls.map((c) => c[1])).toEqual(['useful', 'useful']);
    await waitFor(() => expect(screen.getByTestId('hunt-leads-live')).toHaveTextContent('Graded 2 leads Useful.'));
    expect(within(list[0]).getByText('Useful')).toBeInTheDocument();
  });

  it('with nothing selected, 3 grades the current row', async () => {
    renderTab();
    const list = await table();
    act(() => list[2].focus());
    fireEvent.keyDown(list[2], { key: '3' });
    await waitFor(() => expect(api.gradeHuntLead).toHaveBeenCalledWith(rows()[2].lead_id, 'not_enough_information'));
    expect(gradedAnnouncement(1, 'benign')).toBe('Graded 1 lead Benign.');
  });

  it('a grading key outside the table does nothing (WCAG 2.1.4)', async () => {
    renderTab();
    await table();
    fireEvent.keyDown(document.body, { key: '1' });
    fireEvent.keyDown(screen.getByTestId('hunt-leads-filters'), { key: '2' });
    expect(api.gradeHuntLead).not.toHaveBeenCalled();
  });

  it('the selection bar has the same grades as buttons', async () => {
    renderTab();
    const list = await table();
    fireEvent.click(within(list[3]).getByRole('checkbox'));
    fireEvent.click(within(screen.getByTestId('hunt-leads-selection')).getByRole('button', { name: 'Benign' }));
    await waitFor(() => expect(api.gradeHuntLead).toHaveBeenCalledWith(rows()[3].lead_id, 'benign'));
  });

  it('Enter opens the lead sheet and Escape returns focus to the row', async () => {
    renderTab();
    const list = await table();
    act(() => list[1].focus());
    fireEvent.keyDown(list[1], { key: 'Enter' });
    const sheet = await screen.findByTestId('hunt-lead-sheet');
    expect(within(sheet).getByRole('heading', { name: `Lead on ${rows()[1].entity.value}` })).toBeInTheDocument();
    await within(sheet).findByTestId('lead-state');
    // The reviewed date names its zone, as the report title does (X3X-13).
    expect(sheet).toHaveTextContent('From the review of Tuesday 15 Dec 2026 (UTC).');
    expect(api.getHuntReport).toHaveBeenCalledWith(reportSample().run_id, expect.anything());
    fireEvent.keyDown(document.activeElement ?? sheet, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('hunt-lead-sheet')).toBeNull());
    await waitFor(() => expect(list[1]).toHaveFocus());
  });

  it('the keyboard help lists the grading keys for a person who may grade', async () => {
    renderTab();
    await table();
    // Round 21 UIG2-D8: the list is the Shortcuts popover in the Leads panel's title row.
    fireEvent.click(screen.getByRole('button', { name: 'Shortcuts' }));
    expect(await screen.findByTestId('hunt-leads-keys')).toHaveTextContent('1, 2, 3 in the table: grade Useful, Benign, Not enough information');
  });

  it('in Demo the grading keys do nothing', async () => {
    renderTab({ demo: true });
    const list = await table();
    act(() => list[0].focus());
    fireEvent.keyDown(list[0], { key: '1' });
    expect(api.gradeHuntLead).not.toHaveBeenCalled();
    // The key says why nothing changed, as the disabled buttons' titles do (X3X-13).
    await waitFor(() => expect(screen.getByTestId('hunt-leads-live')).toHaveTextContent('Demo mode: these reports cannot be changed.'));
  });

  it('a reader cannot grade: no keys, no grade buttons', async () => {
    grants.current = new Set(['hunts:read']);
    renderTab();
    const list = await table();
    act(() => list[0].focus());
    fireEvent.keyDown(list[0], { key: '1' });
    expect(api.gradeHuntLead).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Shortcuts' }));
    expect(await screen.findByTestId('hunt-leads-keys')).not.toHaveTextContent('grade');
  });
});

describe('the rows, filters and bounds (6.2)', () => {
  it('reads the last 14 reviewed dates by default and at most 31 days at once', () => {
    const now = Date.parse('2026-12-16T10:00:00Z');
    expect(leadsWindow({ from: 'now-14d', to: 'now' }, 'utc', now)).toEqual({ from: '2026-12-03', to: '2026-12-16', clamped: false });
    expect(leadsWindow({ from: '2026-10-01T00:00:00Z', to: '2026-12-16T00:00:00Z' }, 'utc', now)).toEqual({
      from: '2026-11-15',
      to: '2026-12-15',
      clamped: true,
    });
  });

  it('a suppressed lead says until when; the more line counts what the days kept back', async () => {
    const list = rows();
    list[0] = { ...list[0], state: 'suppressed', suppressed_until: '2027-01-12T00:00:00Z' };
    api.listHuntLeads.mockResolvedValue({ items: list, next: null, more_in_reports: 7 });
    renderTab();
    const shown = await table();
    expect(shown[0]).toHaveTextContent('Suppressed until 12 Jan 2027');
    expect(screen.getByTestId('hunt-leads-more')).toHaveTextContent("7 more leads in these days' reports.");
  });

  it('the state filter reads the server again with the state', async () => {
    renderTab();
    await table();
    const trigger = screen.getByRole('combobox', { name: 'State' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Promoted to a case' }));
    await waitFor(() => expect(api.listHuntLeads).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'promoted' }), expect.anything()));
  });

  it('the sample answer reads as rows', async () => {
    api.listHuntLeads.mockResolvedValue(leadsSample());
    renderTab();
    expect((await table()).length).toBe(leadsSample().items?.length);
  });

  it("the Reviewed column names the review's zone, as the report title does (CX-12)", async () => {
    renderTab({ zone: 'Europe/London' });
    await table();
    expect(screen.getByRole('columnheader', { name: 'Reviewed (Europe/London)' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Reviewed' })).toBeNull();
  });

  it('on a phone the list names the zone of its reviewed dates once (CX-12)', async () => {
    renderTab({ zone: 'Asia/Kolkata', phone: true });
    await screen.findByTestId('hunt-leads-phone');
    // The Leads panel's caption (Round 21 UIG2-D14).
    expect(screen.getByTestId('hunt-leads-zone')).toHaveTextContent('reviewed dates in Asia/Kolkata');
  });
});

describe('suppressions (at the manage floor)', () => {
  it('lists the active suppressions and removes one', async () => {
    api.listHuntSuppressions.mockResolvedValue(suppressionsSample());
    api.removeHuntSuppression.mockResolvedValue({ removed: true });
    renderTab();
    const panel = await screen.findByTestId('hunt-suppressions');
    const items = suppressionsSample().items ?? [];
    if (!items.length) {
      // I57: the panel draws while the suppressions read is in flight; wait for its answer.
      await waitFor(() => expect(panel).toHaveTextContent('No lead is hidden.'));
      return;
    }
    const remove = await within(panel).findAllByRole('button', { name: 'Remove' });
    fireEvent.click(remove[0]);
    await waitFor(() => expect(api.removeHuntSuppression).toHaveBeenCalledWith(items[0].id));
  });

  it('a person without hunts:manage cannot remove one', async () => {
    grants.current = new Set(['hunts:read', 'hunts:run']);
    api.listHuntSuppressions.mockResolvedValue({
      items: [{ id: 'sup-1', lead_key: '0123456789abcdef', method: 'first_seen', expires_at: '2027-01-12T00:00:00Z', label: 'rmenon' }],
      active: 1,
      limit: 500,
    });
    renderTab();
    const panel = await screen.findByTestId('hunt-suppressions');
    await within(panel).findByText('rmenon');
    expect(within(panel).queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(panel).toHaveTextContent('First-seen pairs, until 12 Jan 2027');
  });
});
