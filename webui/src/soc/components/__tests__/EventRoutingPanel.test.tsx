/** Round 19 (EVR, SPEC 5.7, 7.3): the Metrics Event routing panel. */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

import type { EventsRoutingSummary, NoiseRoutingDay } from '@/lib/types';

import { EventRoutingPanel, routingRows, routingTotals } from '../EventRoutingPanel';

expect.extend(toHaveNoViolations);

const DAYS: NoiseRoutingDay[] = [
  { day: '2026-12-10', by_signal: {}, no_signal: 0, deferred_share: 0, deferred_cap: 0, undeclared_volume: 0, event_clusters: 0 },
  {
    day: '2026-12-11',
    by_signal: { severity: 4, asset: 1, volume: 2 },
    no_signal: 30,
    deferred_share: 2,
    deferred_cap: 1,
    undeclared_volume: 5,
    event_clusters: 40,
  },
  {
    day: '2026-12-12',
    by_signal: { reputation: 3, severity: 1 },
    no_signal: 12,
    deferred_share: 0,
    deferred_cap: 0,
    undeclared_volume: 0,
    event_clusters: 16,
  },
];

const signal: EventsRoutingSummary = { mode: 'signal', changed_on_upgrade: false, undeclared: [], counts: { event_activity_open: 4 } };

describe('routing totals', () => {
  it('counts the six signals as sent, never the routing score', () => {
    expect(routingTotals(DAYS)).toEqual({
      forwarded: 9,
      noSignal: 42,
      deferredShare: 2,
      deferredCap: 1,
      days: 3,
      since: '2026-12-11',
    });
  });

  it('gives one chart row per day with every series', () => {
    const rows = routingRows(DAYS);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toMatchObject({ day: '2026-12-11', severity: 4, asset: 1, volume: 2, no_signal: 30, rule: 0 });
  });
});

describe('EventRoutingPanel', () => {
  it('shows the four figures with an Explain each, the chart and its table', async () => {
    const { container } = render(<EventRoutingPanel hours={72} days={DAYS} loadSummary={async () => signal} />);
    const figures = await screen.findByTestId('event-routing-figures');
    expect(figures).toHaveTextContent('Sent on a signal9');
    expect(figures).toHaveTextContent('New event activity42');
    expect(figures).toHaveTextContent('Stopped by the events share2');
    expect(figures).toHaveTextContent('Deferred by the per-poll cap1');
    expect(screen.getByRole('img', { name: /Event clusters sent to an investigation per UTC day/ })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Event routing per UTC day' })).toBeInTheDocument();
    expect(screen.getByTestId('event-routing-since')).toHaveTextContent('Signal routing since 11 Dec 2026.');
    expect(screen.queryByTestId('event-routing-volume')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says when nothing was routed', async () => {
    render(<EventRoutingPanel hours={24} days={[DAYS[0]]} loadSummary={async () => signal} />);
    expect(await screen.findByTestId('event-routing-empty')).toHaveTextContent('No event clusters in this window.');
  });

  it('says when event routing is on the routing score', async () => {
    render(<EventRoutingPanel hours={24} days={DAYS} loadSummary={async () => ({ ...signal, mode: 'volume' })} />);
    expect(await screen.findByTestId('event-routing-volume')).toHaveTextContent('Event routing is on the routing score.');
  });

});
