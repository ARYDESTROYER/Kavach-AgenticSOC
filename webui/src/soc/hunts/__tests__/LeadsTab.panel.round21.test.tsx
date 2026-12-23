/**
 * The Leads tab on a panel (Round 21 UIG2-D8, D10, D14): the panel counts the rows once, the
 * selection controls show in its title row only while something is selected, the keyboard list
 * is a Shortcuts popover that returns focus, the phone list is a panel captioned with the zone,
 * and no Hunts control carries the Demo reason as a native title.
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

import { LeadsTab } from '../LeadsTab';
import { reportSample, suppressionsSample } from './fixtures';
import { DEMO_DISABLED_REASON } from '../text';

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

describe('the Leads panel', () => {
  it('the Leads panel counts the rows once', async () => {
    renderTab();
    await table();
    const panel = screen.getByTestId('hunt-leads-panel');
    expect(panel).toHaveClass('surface-panel');
    expect(within(panel).getByRole('heading', { name: 'Leads' })).toBeInTheDocument();
    expect(panel.querySelector('[data-panel-count]')).toHaveTextContent('5');
    expect(screen.queryByText('5 leads')).toBeNull();
    // The table sits flush: no bordered wrapper of its own.
    expect(panel.querySelector('.rounded-lg.border')).toBeNull();
    // The Sample column holds its badge inside the cell's padding (96px, the badge about 52px).
    expect(panel.querySelector('col[data-col="sample"]')).toHaveClass('w-24');
  });

  it('selection controls appear in the title row only while something is selected', async () => {
    renderTab();
    const list = await table();
    expect(screen.queryByTestId('hunt-leads-selection')).toBeNull();
    act(() => list[0].focus());
    fireEvent.keyDown(list[0], { key: ' ' });
    const selection = screen.getByTestId('hunt-leads-selection');
    expect(selection.closest('[data-panel-title-row]')).not.toBeNull();
    expect(selection).toHaveTextContent('1 selected');
    for (const b of within(selection).getAllByRole('button')) expect(b).not.toHaveAttribute('title');
    fireEvent.click(within(selection).getByRole('button', { name: 'Clear' }));
    expect(screen.queryByTestId('hunt-leads-selection')).toBeNull();
  });

  it('Shortcuts opens the key list and returns focus', async () => {
    renderTab();
    await table();
    const button = screen.getByRole('button', { name: 'Shortcuts' });
    expect(button.closest('[data-panel-title-row]')).not.toBeNull();
    act(() => button.focus());
    fireEvent.click(button);
    expect(await screen.findByTestId('hunt-leads-keys')).toHaveTextContent('Enter: open the lead');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('hunt-leads-keys')).toBeNull());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('on a phone the list is a Leads panel captioned with the zone', async () => {
    renderTab({ phone: true, zone: 'Europe/London' });
    const list = await screen.findByTestId('hunt-leads-phone');
    const panel = list.closest('.surface-panel') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(within(panel).getByRole('heading', { name: 'Leads' })).toBeInTheDocument();
    // It counts its rows as the desktop panel does.
    expect(panel.querySelector('[data-panel-count]')).toHaveTextContent('5');
    expect(screen.getByTestId('hunt-leads-zone')).toHaveTextContent('reviewed dates in Europe/London');
    expect(list.className).not.toMatch(/rounded-md border/);
  });

  it('in Demo the bulk grades and suppression removals carry no native title', async () => {
    api.listHuntSuppressions.mockResolvedValue(suppressionsSample());
    renderTab({ demo: true });
    const list = await table();
    act(() => list[0].focus());
    fireEvent.keyDown(list[0], { key: ' ' });
    expect(document.querySelectorAll(`[title="${DEMO_DISABLED_REASON}"]`)).toHaveLength(0);
  });
});

describe('the Suppressions panel', () => {
  it('waits for the leads, so the table arriving pushes nothing down (UIG2 11.3)', async () => {
    let resolve: (v: unknown) => void = () => {};
    api.listHuntLeads.mockReturnValue(new Promise((r) => (resolve = r)));
    renderTab();
    expect(screen.queryByTestId('hunt-suppressions')).toBeNull();
    resolve({ items: rows(), next: null, more_in_reports: 0 });
    await table();
    expect(await screen.findByTestId('hunt-suppressions')).toBeInTheDocument();
  });

  it('stays while a filter change reads the leads again, and reads its own list once', async () => {
    renderTab();
    await table();
    expect(await screen.findByTestId('hunt-suppressions')).toBeInTheDocument();
    await waitFor(() => expect(api.listHuntSuppressions).toHaveBeenCalledTimes(1));
    // The next leads read stays pending: the leads show their loading frame meanwhile.
    api.listHuntLeads.mockReturnValue(new Promise(() => {}));
    const trigger = screen.getByRole('combobox', { name: 'State' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Promoted to a case' }));
    await waitFor(() => expect(api.listHuntLeads).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'promoted' }), expect.anything()));
    expect(screen.queryAllByTestId('hunt-lead-row')).toHaveLength(0);
    expect(screen.getByTestId('hunt-suppressions')).toBeInTheDocument();
    expect(api.listHuntSuppressions).toHaveBeenCalledTimes(1);
  });

  it('shows under a leads load failure too', async () => {
    api.listHuntLeads.mockRejectedValue(new Error('down'));
    renderTab();
    expect(await screen.findByTestId('hunt-suppressions')).toBeInTheDocument();
  });
});
