/**
 * Round 19 (EVR, SPEC 5.6, 7.3): the noise flow counts records, states the Alert
 * reduction's basis, says how many records came from event feeds, and shows an Event
 * activity lane when event feeds sent records.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

import { NoiseFunnel } from '../NoiseFunnel';
import { roleSplitText } from '../NoiseEventLane';
import { alertReduction } from '../alert-reduction';
import { alertReductionBasisText } from '@/lib/explain/events-routing';
import type { NoiseReduction } from '@/lib/types';

expect.extend(toHaveNoViolations);

function stage(key: string, label: string, total: number) {
  return { key, label, source: 'counters', deterministic: true, total, by_severity: {} };
}

function fixture(over: Partial<NoiseReduction> = {}): NoiseReduction {
  return {
    window_hours: 24,
    generated_at: '2026-12-12T00:00:00Z',
    bands: ['critical', 'high', 'medium', 'low', 'info'],
    stages: [
      stage('ingested', 'Records ingested', 12_450),
      stage('clustered', 'After clustering', 900),
      { ...stage('cases', 'Cases opened', 60), source: 'cases' },
      { ...stage('auto_cleared', 'Auto-cleared', 40), source: 'cases' },
      { ...stage('escalated', 'Escalated', 20), source: 'cases' },
      { ...stage('needs_human', 'Needs human', 20), source: 'cases' },
      { ...stage('closed', 'Closed by human', 5), source: 'cases' },
    ],
    drops: { suppressed: 0, ignored: 0 },
    reduction: { overall_pct: 99, human_reduction_pct: 99 },
    counters: { available: true, since: '2026-12-01T00:00:00Z', incomplete: false },
    cases_meta: { truncated: false, store_total: 60, fetched: 60 },
    ...over,
  } as NoiseReduction;
}

const SPLIT = {
  role_split: {
    available: true,
    complete: true,
    from: '2026-12-11T00:00:00Z',
    events_ingested: 12_000,
    other_ingested: 450,
    events_clustered: 800,
  },
  alert_reduction: { basis: 'alert_feeds' as const, records: 450, cases: 18, rate: 96, from: '2026-12-11T00:00:00Z' },
  event_lane: { records: 12_000, clusters: 800, event_activity_open: 37, forwarded_on_signal: 12, held: 788 },
};

describe('Alert reduction basis', () => {
  it('counts alert-feed records and the cases they opened when event feeds sent records', () => {
    const figure = alertReduction(fixture(SPLIT));
    expect(figure).toMatchObject({ basis: 'alert_feeds', records: 450, cases: 18, text: '96%' });
  });

  it('counts every record otherwise, as before', () => {
    const figure = alertReduction(fixture());
    expect(figure).toMatchObject({ basis: 'all_records', records: 12_450, cases: 60, text: '>99%' });
  });

  it('states the basis in words', () => {
    expect(alertReductionBasisText('alert_feeds', '11 Dec 2026')).toBe(
      'Counts records from every feed except those declared as Events, and the cases they opened, from 11 Dec 2026. Event feeds are counted in Event activity.',
    );
    expect(alertReductionBasisText('all_records', null)).toBe(
      'Counts every record ingested; no Events feed sent records in this window.',
    );
  });
});

describe('the noise flow with event feeds', () => {
  it('reads Records ingested and the alert-feed basis', () => {
    render(<NoiseFunnel data={fixture(SPLIT)} animate={false} rollNumerals={false} />);
    expect(screen.getAllByText('Records ingested').length).toBeGreaterThan(0);
    expect(screen.getByTestId('noise-alert-reduction')).toHaveTextContent('450 alert-feed records became 18 cases');
  });

  it('says how many records came from event feeds, and since when while the split is partial', () => {
    render(<NoiseFunnel data={fixture(SPLIT)} animate={false} rollNumerals={false} />);
    expect(screen.getByTestId('noise-role-split')).toHaveTextContent(
      'Records ingested 12,450, of which 12,000 from event feeds.',
    );
    const partial = fixture({ ...SPLIT, role_split: { ...SPLIT.role_split, complete: false } });
    expect(roleSplitText(partial, 'utc')).toBe('of which 12,000 from event feeds from 11 Dec 2026');
  });

  it('draws the Event activity lane with four explained figures', async () => {
    const { container } = render(<NoiseFunnel data={fixture(SPLIT)} animate={false} rollNumerals={false} />);
    const lane = screen.getByRole('region', { name: 'Event activity' });
    expect(lane).toHaveAttribute('data-testid', 'noise-event-lane');
    const figures = lane.querySelectorAll('[data-lane-figure]');
    expect(Array.from(figures).map((f) => f.getAttribute('data-lane-figure'))).toEqual([
      'records',
      'clusters',
      'event_activity_open',
      'forwarded_on_signal',
    ]);
    expect(lane).toHaveTextContent('Records from event feeds12,000');
    expect(lane).toHaveTextContent('Open Event activity37');
    expect(lane).toHaveTextContent('Sent on a signal12');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows no lane and no split without event feeds', () => {
    render(<NoiseFunnel data={fixture()} animate={false} rollNumerals={false} />);
    expect(screen.queryByTestId('noise-event-lane')).not.toBeInTheDocument();
    expect(screen.queryByTestId('noise-role-split')).not.toBeInTheDocument();
    expect(screen.getByTestId('noise-alert-reduction')).toHaveTextContent('12,450 records became 60 cases');
  });
});
