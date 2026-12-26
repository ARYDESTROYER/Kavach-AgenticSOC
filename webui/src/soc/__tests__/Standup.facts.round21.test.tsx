/**
 * Round 21 (UIG1, SPEC 4.4.3 and 11.1): Standup's facts as words and figures. The attention
 * row's risk is a figure with its band word inside its explainer; "Limited data", "Breached"
 * and a read-only action item status are status dots; the workload counts are foreground
 * figures with muted nouns and no colour. Harness copied from standup-report.test.tsx.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';

const { fetchReportMock } = vi.hoisted(() => ({ fetchReportMock: vi.fn() }));

// Co-located report API: the page imports these named exports.
vi.mock('../pages/Standup.report.api', async () => {
  const actual = await vi.importActual<typeof import('../pages/Standup.report.api')>(
    '../pages/Standup.report.api',
  );
  return {
    ...actual,
    fetchStandupReport: fetchReportMock,
    createActionItem: vi.fn().mockResolvedValue({ item: {} }),
    updateActionItem: vi.fn().mockResolvedValue({ item: {} }),
    deleteActionItem: vi.fn().mockResolvedValue({ ok: true }),
    acknowledgeHandoff: vi.fn().mockResolvedValue({ ack: {} }),
  };
});

// Shared client: only `standup` (prose) + `getSettings` (window seed) are used here.
const { standupMock, getSettingsMock } = vi.hoisted(() => ({
  standupMock: vi.fn(),
  getSettingsMock: vi.fn(),
}));

vi.mock('@/lib/api', async () => ({
  ...(await vi.importActual<typeof import('@/lib/api')>('@/lib/api')),
  api: {
    standup: standupMock,
    getSettings: getSettingsMock,
  },
}));

// Auth: render with the case-write grant + a known username so RBAC-gated controls show.
const { authState } = vi.hoisted(() => ({ authState: { canViewMetrics: true, canWrite: true } }));
vi.mock('@/soc/auth', () => ({
  useAuth: () => ({
    username: 'tester',
    hasPermission: (resource: string, action: string) =>
      resource === 'metrics' && action === 'view'
        ? authState.canViewMetrics
        : resource === 'cases' && action === 'write'
          ? authState.canWrite
          : true,
    authEnabled: false,
  }),
}));


import Standup from '../pages/Standup';
import type { StandupReport } from '../pages/Standup.report.api';

const REPORT: StandupReport = {
  enabled: true,
  window_hours: 24,
  window: '2026-06-30/swing',
  generated_at: '2026-06-30T08:00:00Z',
  shift: {},
  attention_queue: [
    {
      case_id: 'case-aaa',
      case_number: 'TLSOC-501',
      display_id: 'TLSOC-501',
      title: 'Suspicious PowerShell on host-12',
      status: 'needs_human',
      verdict: 'needs_human',
      risk_score: 88,
      severity_band: 'critical',
      priority_level: 'P1',
      assignee: 'alice',
      entity: '10.0.0.12',
      age_minutes: 240,
      urgency: 0.91,
    },
    {
      case_id: 'case-bbb',
      case_number: 'TLSOC-502',
      display_id: 'TLSOC-502',
      title: 'Brute force against vpn',
      status: 'escalated',
      verdict: '',
      risk_score: 64,
      severity_band: 'high',
      priority_level: 'P2',
      assignee: '',
      entity: 'vpn-gw',
      age_minutes: 30,
      urgency: 0.6,
    },
  ],
  sla_aging: {
    enabled: true,
    warn_fraction: 0.8,
    by_priority: {},
    totals: { open: 5, breached: 1, about_to_breach: 2 },
    breached: [
      {
        case_id: 'case-aaa',
        display_id: 'TLSOC-501',
        priority_level: 'P1',
        age_minutes: 240,
        target_minutes: 60,
        overdue_minutes: 180,
      },
    ],
    about_to_breach: [],
  },
  workload: [
    { analyst: 'alice', open: 3, escalated: 1, needs_human: 1 },
    { analyst: '(unassigned)', open: 2, escalated: 0, needs_human: 0 },
  ],
  deltas: {
    open: { current: 5, prior: 8, delta: -3 },
    needs_human: { current: 2, prior: 1, delta: 1 },
    needs_human_verdict: { current: 4, prior: 1, delta: 3 },
    escalated: { current: 1, prior: 1, delta: 0 },
    unassigned: { current: 2, prior: 4, delta: -2 },
    sla_breached: { current: 1, prior: 0, delta: 1 },
  },
  action_items: [
    { id: 'ai-1', title: 'Chase the firewall team', owner: 'bob', status: 'open', created_at: '2026-06-30T07:00:00Z', note: '' },
  ],
  acknowledgements: [],
  degraded: false,
};


const NO_CHIP = /(^|\s)(bg-|border|rounded|px-)/;

/**
 * Let the KPI tiles' lazily loaded numeral (KpiTile's `AnimatedNumber`) resolve inside act,
 * so the suspended module never lands after an assertion (a stderr warning under the
 * strict runner when the machine is busy).
 */
async function renderLoaded() {
  render(<Standup onNavigate={vi.fn()} />);
  const title = await screen.findByText('Suspicious PowerShell on host-12');
  await act(async () => {
    await import('../components/motion/AnimatedNumber');
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return title;
}

describe('Standup facts (Round 21, UIG1)', () => {
  beforeEach(() => {
    fetchReportMock.mockReset().mockResolvedValue(REPORT);
    standupMock.mockReset().mockResolvedValue({ summary: 'Quiet shift overall.', enabled: true });
    getSettingsMock.mockReset().mockResolvedValue({ prefs: { standup: { window_hours: 24 } } });
    authState.canViewMetrics = true;
    authState.canWrite = true;
    window.localStorage.clear();
  });

  it("the attention row's risk reads as a figure with its band", async () => {
    const title = await renderLoaded();
    const row = title.closest('li') as HTMLElement;
    const risk = row.querySelector('[data-risk-band]') as HTMLElement;
    expect(risk).toHaveTextContent('Risk 88 Critical');
    expect(risk).toHaveAttribute('data-risk-band', 'critical');
    expect(risk.className).not.toMatch(NO_CHIP);
    // Still inside its explainer's trigger.
    expect(risk.closest('button, [role="button"], [data-explain-trigger]')).not.toBeNull();
  });

  it('Limited data, Breached and the action item status are status dots', async () => {
    fetchReportMock.mockReset().mockResolvedValue({ ...REPORT, degraded: true });
    authState.canWrite = false;
    await renderLoaded();
    const limited = screen.getByText('Limited data').closest('[data-status-tone]');
    expect(limited).toHaveAttribute('data-status-tone', 'warning');
    const breaches = screen.getByRole('list', { name: 'Cases past their response target' });
    const breached = within(breaches).getByText('Breached').closest('[data-status-tone]');
    expect(breached).toHaveAttribute('data-status-tone', 'critical');
    const item = screen.getByText('Chase the firewall team').closest('li') as HTMLElement;
    const status = within(item).getByText('Open').closest('[data-status-tone]');
    expect(status).toHaveAttribute('data-status-tone', 'neutral');
    for (const dot of document.querySelectorAll('[data-status-tone]')) expect(dot.className).not.toMatch(/(^|\s)(border|rounded-md|px-)/);
  });

  it('the workload counts are foreground figures with muted nouns and no colour', async () => {
    await renderLoaded();
    const counts = screen.getByTestId('standup-workload-counts');
    expect(counts).toHaveTextContent('1 escalated·1 awaiting');
    const figures = counts.querySelectorAll('.tabular-nums');
    expect(figures).toHaveLength(2);
    for (const figure of figures) expect(figure).toHaveClass('text-foreground');
    expect(within(counts).getByText('escalated')).toHaveClass('text-muted-foreground');
    expect(within(counts).getByText('awaiting')).toHaveClass('text-muted-foreground');
    expect(counts.innerHTML).not.toMatch(/text-(critical|high|medium|warning|success)/);
    expect(counts.querySelector('[aria-hidden]')?.textContent).toBe('·');
    // A row with no escalated or awaiting cases shows no counts.
    expect(screen.getAllByTestId('standup-workload-counts')).toHaveLength(1);
  });

  it('the open total carries its noun, set apart from the breakdown', async () => {
    await renderLoaded();
    const [alice, unassigned] = within(screen.getByRole('list', { name: 'Analyst workload' })).getAllByRole('listitem');
    // "1 escalated · 1 awaiting · 3 open": the total never reads as a third breakdown count.
    expect(alice).toHaveTextContent('alice1 escalated·1 awaiting·3 open');
    const total = within(alice).getByTestId('standup-workload-total');
    expect(within(total).getByText('3')).toHaveClass('font-semibold', 'text-foreground');
    expect(within(total).getByText('open')).toHaveClass('text-muted-foreground');
    // A row with no breakdown shows the total alone, with no separator before it.
    expect(unassigned).toHaveTextContent('Unassigned2 open');
    expect(within(alice).getByTestId('standup-workload-sep')).toHaveAttribute('aria-hidden');
    expect(within(unassigned).queryByTestId('standup-workload-sep')).toBeNull();
  });
});
