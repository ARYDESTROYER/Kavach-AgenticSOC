/**
 * Round 19 (EVR fix round): the routing panel and the noise lane lead to Event activity (X3), and
 * the panel says what it can when only undeclared feeds routed or nothing was sent (X8).
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DASH } from '@/lib/format';
import type { EventsRoutingSummary, NoiseReduction, NoiseRoutingDay } from '@/lib/types';

const navigate = vi.fn();
vi.mock('@/soc/router', () => ({ useNavigateOptional: () => navigate }));

import {
  EventRoutingPanel,
  ROUTING_NONE_SENT_TEXT,
  ROUTING_UNDECLARED_ONLY_TEXT,
} from '../EventRoutingPanel';
import { NoiseEventLane } from '../NoiseEventLane';

const signal: EventsRoutingSummary = { mode: 'signal', changed_on_upgrade: false, undeclared: [], counts: { event_activity_open: 4 } };

function day(over: Partial<NoiseRoutingDay>): NoiseRoutingDay {
  return { day: '2026-12-12', by_signal: {}, no_signal: 0, deferred_share: 0, deferred_cap: 0, undeclared_volume: 0, event_clusters: 0, ...over };
}

describe('the Event routing panel (X3, X8)', () => {
  it('is empty, and says why, when only feeds with no declared role routed', async () => {
    navigate.mockReset();
    render(<EventRoutingPanel hours={24} days={[day({ undeclared_volume: 40 })]} loadSummary={async () => signal} />);
    const empty = await screen.findByTestId('event-routing-empty');
    expect(empty).toHaveTextContent(ROUTING_UNDECLARED_ONLY_TEXT);
    expect(screen.queryByTestId('event-routing-figures')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByTestId('event-routing-set-role'));
    expect(navigate).toHaveBeenCalledWith('settings', { section: 'advanced', anchor: 'advanced-event-routing' });
  });

  it('says none were sent in place of an empty bar area', async () => {
    render(<EventRoutingPanel hours={24} days={[day({ no_signal: 12 })]} loadSummary={async () => signal} />);
    expect(await screen.findByTestId('event-routing-none-sent')).toHaveTextContent(ROUTING_NONE_SENT_TEXT);
    expect(screen.queryByTestId('event-routing-chart')).not.toBeInTheDocument();
    expect(screen.getByTestId('event-routing-figures')).toHaveTextContent('New event activity12');
  });

  it('opens Event activity in Case Manager', async () => {
    navigate.mockReset();
    render(<EventRoutingPanel hours={24} days={[day({ no_signal: 3 })]} loadSummary={async () => signal} />);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Open Event activity' }));
    expect(navigate).toHaveBeenCalledWith('case_manager', { queueScope: 'events' });
  });
});

describe('the noise flow Event activity lane (X3)', () => {
  it('shows the open Event activity the server counted now, and a dash when it could not', () => {
    // The integration review (BE-SEAM-5): the figure is the store's count now, or null.
    const base = {
      stages: [{ key: 'ingested', label: 'Records ingested', total: 100 }],
      role_split: { available: true, complete: true, from: null, events_ingested: 80, other_ingested: 20, events_clustered: 5 },
    };
    const lane = { records: 80, clusters: 5, forwarded_on_signal: 1, held: 4 };
    const { rerender, container } = render(
      <NoiseEventLane data={{ ...base, event_lane: { ...lane, event_activity_open: 7 } } as unknown as NoiseReduction} />,
    );
    const figure = () => container.querySelector('[data-lane-figure="event_activity_open"] dd');
    expect(figure()).toHaveTextContent('7');
    rerender(<NoiseEventLane data={{ ...base, event_lane: { ...lane, event_activity_open: null } } as unknown as NoiseReduction} />);
    expect(figure()).toHaveTextContent(DASH);
    expect(figure()?.querySelector('button')).toBeNull();
  });

  it('opens Event activity in Case Manager', async () => {
    navigate.mockReset();
    const data = {
      stages: [{ key: 'ingested', label: 'Records ingested', total: 100 }],
      role_split: { available: true, complete: true, from: null, events_ingested: 80, other_ingested: 20, events_clustered: 5 },
      event_lane: { records: 80, clusters: 5, event_activity_open: 4, forwarded_on_signal: 1, held: 4 },
    } as unknown as NoiseReduction;
    render(<NoiseEventLane data={data} />);
    await userEvent.setup().click(screen.getByTestId('noise-event-lane-open'));
    expect(navigate).toHaveBeenCalledWith('case_manager', { queueScope: 'events' });
  });
});
