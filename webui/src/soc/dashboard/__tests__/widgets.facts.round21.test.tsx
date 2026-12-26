/**
 * Round 21 (UIG1, SPEC 4.4.11): the dashboard widgets that show case facts draw them as words
 * and figures. Needs attention now reads its risk as a figure with its band word ("64 High",
 * no "Risk" label in its Risk column); Recent cases gives the AI verdict a 10rem column and
 * truncating words with the whole verdict as their title. The board harness is the widget
 * states suite's.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, waitFor, within } from '@testing-library/react';

const apiMocks = vi.hoisted(() => ({
  getMetrics: vi.fn(),
  listCases: vi.fn(),
  get: vi.fn(),
  metricsTrends: vi.fn(),
  noiseReduction: vi.fn(),
  usageSummary: vi.fn(),
  getAgentImprovement: vi.fn(),
  auth: { me: vi.fn() },
}));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), api: apiMocks }));

const { breakdownMock } = vi.hoisted(() => ({ breakdownMock: vi.fn() }));
vi.mock('@/lib/api-dashboards', async (orig) => ({
  ...(await orig<typeof import('@/lib/api-dashboards')>()),
  getMetricsBreakdown: breakdownMock,
}));

const { fetchPostureMock, fetchMitreMock } = vi.hoisted(() => ({ fetchPostureMock: vi.fn(), fetchMitreMock: vi.fn() }));
vi.mock('@/soc/pages/Metrics.posture.api', async (orig) => ({
  ...(await orig<typeof import('@/soc/pages/Metrics.posture.api')>()),
  fetchPosture: fetchPostureMock,
  fetchMitreCoverage: fetchMitreMock,
}));

import type { DashboardWidget } from '@/lib/types';
import { DashboardDataProvider } from '@/soc/dashboard/DashboardDataProvider';
import { WidgetGrid } from '@/soc/dashboard/WidgetGrid';

import {
  AGENT_IMPROVEMENT,
  COVERAGE,
  SHIFT_REPORT,
  USAGE,
  fixtureBreakdown,
  fixtureGet,
  noise,
  posture,
  trends,
} from './dashboard-fixtures';
import { loadWidgetBodies } from './widget-chunks';

function w(type: string, options: Record<string, unknown> = {}, i = type, x = 0): DashboardWidget {
  return { i, type, x, y: 0, w: 4, h: 3, options } as unknown as DashboardWidget;
}

function board(
  widgets: DashboardWidget[],
  props: { can?: (r: string, a: string) => boolean; objectScoped?: boolean } = {},
) {
  return render(
    <DashboardDataProvider
      window="now-24h"
      objectScoped={'objectScoped' in props ? props.objectScoped : false}
      can={props.can}
      widgets={widgets}
    >
      <WidgetGrid widgets={widgets} />
    </DashboardDataProvider>,
  );
}

function cell(type: string): HTMLElement {
  const el = document.querySelector(`[data-widget-type="${type}"]`);
  if (!el) throw new Error(`no ${type} on the board`);
  return el as HTMLElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.getMetrics.mockResolvedValue({ active_risk_index: 46, active_risk_case_count: 3 });
  apiMocks.listCases.mockResolvedValue({ cases: [], total: 0 });
  apiMocks.get.mockImplementation((path: string) => fixtureGet(path));
  apiMocks.metricsTrends.mockImplementation((hours: number) => Promise.resolve(trends(Math.min(hours, 24))));
  apiMocks.noiseReduction.mockResolvedValue(noise());
  apiMocks.usageSummary.mockResolvedValue(USAGE);
  apiMocks.getAgentImprovement.mockResolvedValue(AGENT_IMPROVEMENT);
  apiMocks.auth.me.mockResolvedValue({ object_scoped: false });
  breakdownMock.mockImplementation((q: { by: string }) => fixtureBreakdown(q));
  fetchPostureMock.mockResolvedValue(posture());
  fetchMitreMock.mockResolvedValue(COVERAGE);
});


const CASES = [
  { case_id: 'r1', case_number: 'CASE-000101', status: 'needs_human', verdict: 'NEEDS_HUMAN', risk_score: 70, created_at: '2026-07-20T10:00:00Z', entity: { type: 'user', value: 'dsingh' } },
  { case_id: 'r2', case_number: 'CASE-000102', status: 'closed', verdict: 'FALSE_POSITIVE', risk_score: 10, created_at: '2026-07-20T09:00:00Z', entity: { type: 'ip', value: '10.0.0.4' } },
  { case_id: 'r3', case_number: 'CASE-000103', status: 'open', risk_score: 30, created_at: '2026-07-20T08:00:00Z' },
];

// I43: the widget bodies are lazy chunks. Load them once before the file (see widget-chunks.ts), so
// a case's one second wait for a body never covers their first, cold load.
beforeAll(async () => {
  await loadWidgetBodies();
});

describe('dashboard widget facts (UIG1)', () => {
  it('Needs attention now reads the risk as a figure with its band', async () => {
    expect(SHIFT_REPORT.attention_queue[0].risk_score).toBe(64);
    board([w('table.attention_queue')]);
    const el = cell('table.attention_queue');
    const table = await waitFor(() => {
      const t = el.querySelector('[data-panel-table]') as HTMLElement | null;
      expect(t?.querySelectorAll('[data-risk-band]').length).toBeGreaterThan(0);
      return t as HTMLElement;
    });
    const figure = table.querySelector('[data-risk-band="high"]') as HTMLElement;
    expect(figure.textContent).toBe('64 High');
    expect(figure).toHaveClass('text-2xs');
    expect(figure).not.toHaveClass('border');
    expect(figure.textContent).not.toMatch(/Risk/);
    // The phone list draws the same figure as its trailing node.
    const list = el.querySelector('[data-panel-list]') as HTMLElement;
    expect(list.querySelector('[data-risk-band="high"]')?.textContent).toBe('64 High');
  });

  it('Recent cases gives the verdict a 10rem column and truncating words with their title', async () => {
    apiMocks.listCases.mockResolvedValue({ cases: CASES, total: CASES.length });
    board([w('table.recent_cases')]);
    const el = cell('table.recent_cases');
    const table = await waitFor(() => {
      const t = el.querySelector('[data-panel-table]') as HTMLElement | null;
      expect(t?.querySelectorAll('[data-testid="case-ai-verdict"]').length).toBe(2);
      return t as HTMLElement;
    });
    // The column widths sit on the table's <col> elements: Case, Entity, Verdict, Age.
    const cols = table.querySelectorAll('col');
    expect((cols[2] as HTMLElement).style.width).toBe('10rem');
    expect(within(table).getByRole('columnheader', { name: 'Verdict' })).toBeInTheDocument();
    const verdict = within(table).getAllByTestId('case-ai-verdict')[0];
    expect(verdict).toHaveTextContent('Needs human review');
    expect(verdict).not.toHaveTextContent('AI verdict');
    expect(verdict).toHaveAttribute('title', 'Needs human review');
    expect(verdict).toHaveClass('max-w-full');
    expect(verdict).not.toHaveClass('border');
    expect(within(verdict).getByText('Needs human review')).toHaveClass('min-w-0', 'truncate');
    // A case without a verdict keeps its words.
    expect(table.textContent).toContain('No verdict yet');
  });
});
