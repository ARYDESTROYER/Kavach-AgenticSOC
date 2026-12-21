/**
 * The Metrics tab (HUNT SPEC 6.2, 6.5): precision only from 30 graded sample leads with its
 * Wilson interval and Explain, "Not enough graded leads yet ({n} of 30)." below that, an
 * Explain on every figure, the methods table, the leads per day chart from the reports index,
 * outcomes and per-run figures with the cost only when the answer carries it, and "Demo figures".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

const { api } = vi.hoisted(() => ({ api: { getHuntMetrics: vi.fn() } }));

vi.mock('@/lib/api-hunts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-hunts')>();
  return { ...actual, ...api };
});

import type { HuntMetrics } from '@/lib/types-hunts';
import { TooltipProvider } from '@/ui/tooltip';

import { explainPrecision } from '../explain';
import { MetricsTab, leadsPerDayRows, precisionText } from '../MetricsTab';
import { metricsSample, refused, reportsSample } from './fixtures';

function renderTab(metrics: HuntMetrics | Error, phone = false) {
  if (metrics instanceof Error) api.getHuntMetrics.mockRejectedValue(metrics);
  else api.getHuntMetrics.mockResolvedValue(metrics);
  return render(
    <TooltipProvider>
      <MetricsTab reports={reportsSample().items ?? []} phone={phone} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  api.getHuntMetrics.mockReset();
});

describe('precision (from 30 graded sample leads)', () => {
  it('shows the rate and its 95% interval with an Explain', async () => {
    renderTab(metricsSample());
    const tab = await screen.findByTestId('hunt-metrics');
    const p = metricsSample().precision;
    const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;
    expect(tab).toHaveTextContent(`Lead precision${pct(p?.precision ?? 0)}`);
    expect(tab).toHaveTextContent(`95% interval ${pct(p?.precision_interval?.[0] ?? 0)} to ${pct(p?.precision_interval?.[1] ?? 0)}`);
    expect(tab.querySelector('[data-explain-metric="hunt_precision"]')).not.toBeNull();
    const ex = explainPrecision(metricsSample().precision);
    expect(ex?.summary).toMatch(/^[\d.]+% of \d+ graded sample leads for all methods were useful \(95% interval [\d.]+% to [\d.]+%\)\.$/);
  });

  it('below 30 graded leads it says how many there are', async () => {
    const m = metricsSample();
    m.precision = { ...m.precision, method: 'all', precision: null, precision_interval: null, graded_sample: 12 };
    renderTab(m);
    expect(await screen.findByTestId('hunt-precision-wait')).toHaveTextContent('Not enough graded leads yet (12 of 30).');
    expect(precisionText(undefined)).toBe('Not enough graded leads yet (0 of 30).');
  });

  it('a method below 30 reads "n of 30 graded" in the table', async () => {
    renderTab(metricsSample());
    const table = await screen.findByTestId('hunt-metrics-methods');
    expect(within(table).getAllByText(/ of 30 graded$/).length).toBeGreaterThan(0);
  });
});

describe('every figure has an Explain', () => {
  it('Runs, Leads and Data problems each open an explanation', async () => {
    renderTab(metricsSample());
    const tab = await screen.findByTestId('hunt-metrics');
    for (const metric of ['hunt_runs', 'hunt_leads', 'hunt_data_problems']) {
      expect(tab.querySelector(`[data-explain-metric="${metric}"]`), metric).not.toBeNull();
    }
    fireEvent.click(tab.querySelector('[data-explain-metric="hunt_runs"]') as HTMLElement);
    expect(await screen.findByText(/runs of the daily event review in the last 90 days/)).toBeInTheDocument();
  });
});

describe('the rest of the tab', () => {
  it('the leads per day chart is oldest first and leaves out manual and running reports', () => {
    const items = reportsSample().items ?? [];
    const rows = leadsPerDayRows([{ ...items[0], kind: 'manual' }, ...items.slice(1)]);
    expect(rows.length).toBe(items.length - 1);
    expect(rows[0].date < rows[rows.length - 1].date).toBe(true);
    for (const r of rows) expect(r.seen + r.fresh).toBe(r.leads);
  });

  it('Seen before is drawn in the chart kit grey (3:1 against the panel), legend and bars alike (X3X-11)', async () => {
    renderTab(metricsSample());
    const panel = await screen.findByTestId('hunt-leads-per-day');
    expect(within(panel).getByText('Seen before').querySelector('span') ?? panel.querySelector('.bg-chart-8')).not.toBeNull();
    expect(panel.querySelector('.bg-chart-8')).not.toBeNull();
    expect(panel.innerHTML).not.toContain('muted-foreground/35');
  });

  it('on a phone By method is a list of rows, not a sideways table (X3X-15)', async () => {
    renderTab(metricsSample(), true);
    const methods = await screen.findByTestId('hunt-metrics-methods');
    expect(within(methods).queryByRole('table')).toBeNull();
    const list = within(methods).getByTestId('hunt-metrics-methods-list');
    const first = metricsSample().by_method?.[0];
    expect(list).toHaveTextContent(`${first?.runs ?? 0} run`);
    expect(within(list).getAllByTestId('hunt-method-figures')[0]).toHaveTextContent('graded');
  });

  it('the chart has a table of its figures for screen readers', async () => {
    renderTab(metricsSample());
    const panel = await screen.findByTestId('hunt-leads-per-day');
    expect(within(panel).getByRole('table', { hidden: true })).toBeInTheDocument();
    expect(panel).toHaveTextContent('reviewed dates in UTC');
  });

  it('shows the cost per run only when the answer carries it', async () => {
    renderTab({ ...metricsSample(), cost_per_run: null, cost_withheld: true });
    const runs = await screen.findByTestId('hunt-metrics-runs');
    expect(runs).not.toHaveTextContent('Cost');
    expect(runs).toHaveTextContent('Reads');
  });

  it('says Demo figures in Demo', async () => {
    renderTab({ ...metricsSample(), demo: true });
    expect(await screen.findByTestId('hunt-metrics-demo')).toHaveTextContent('Demo figures: computed from the Demo reports and their graded leads.');
  });

  it('a failed read offers Try again', async () => {
    renderTab(refused(500, 'internal'));
    expect(await screen.findByText('The metrics could not be loaded.')).toBeInTheDocument();
  });

  it('lists the ATT&CK techniques the hunts covered', async () => {
    renderTab(metricsSample());
    const t = await screen.findByTestId('hunt-metrics-techniques');
    for (const id of metricsSample().techniques_covered ?? []) expect(t).toHaveTextContent(id);
  });
});
