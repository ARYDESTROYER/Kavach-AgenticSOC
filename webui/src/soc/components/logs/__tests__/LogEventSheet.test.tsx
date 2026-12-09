/**
 * "View event" (Round 18, LOGQ SPEC §8): the side sheet that reads one raw log event
 * again through `GET /api/logs/event`. It shows a loading state, the event's main fields
 * and the whole document as text (never markup), says in words why an event is not
 * available (aged out of a live-tail ring, gone from the source, a source that did not
 * answer, with Try again for the last), and an error with Try again.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { LogEventView } from '@/lib/types';

import { LogEventSheet, eventFacts, eventTimeUtc } from '../LogEventSheet';

const REF = { source_id: 'demo-elastic', id: 'demo-es-0007', index: 'logs-demo-ecs-2026.12.07' };
const VIEW: LogEventView = {
  source_id: 'demo-elastic',
  source_name: 'Elasticsearch (ECS logs)',
  id: 'demo-es-0007',
  index: 'logs-demo-ecs-2026.12.07',
  available: true,
  reason: null,
  ts: '2026-12-07T19:19:26Z',
  row: { source_ip: '10.20.1.23', user: 'svc_bureau', host: 'appsrv02', message: '<script>alert(1)</script>' },
  raw: { '@timestamp': '2026-12-07T19:19:26Z', destination: { ip: '198.51.100.77' }, message: '<img src=x>' },
};

function show(load: (ref: typeof REF) => Promise<LogEventView>, onOpenChange = vi.fn()) {
  return render(<LogEventSheet eventRef={REF} onOpenChange={onOpenChange} load={load} />);
}

describe('LogEventSheet', () => {
  it('loads, then shows the main fields and the whole event as text', async () => {
    let resolve: (view: LogEventView) => void = () => undefined;
    const load = vi.fn(() => new Promise<LogEventView>((r) => (resolve = r)));
    show(load);
    const sheet = screen.getByTestId('log-event-sheet');
    expect(within(sheet).getByRole('heading', { name: 'Raw event' })).toBeInTheDocument();
    expect(within(sheet).getByText('Loading the event')).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith(REF, expect.any(AbortSignal));
    resolve(VIEW);
    const facts = await within(sheet).findByTestId('log-event-facts');
    expect(facts).toHaveTextContent('Elasticsearch (ECS logs)');
    expect(facts).toHaveTextContent('2026-12-07 19:19:26 UTC');
    expect(facts).toHaveTextContent('logs-demo-ecs-2026.12.07');
    expect(facts).toHaveTextContent('<script>alert(1)</script>');
    expect(sheet.querySelector('script, img')).toBeNull();
    expect(within(sheet).getByRole('button', { name: 'Copy JSON' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it.each([
    ['aged_out', /no longer held/],
    ['not_found', /no longer holds this event/],
  ] as const)('says why a %s event is not available', async (reason, words) => {
    show(() => Promise.resolve({ ...VIEW, available: false, reason, row: {}, raw: {} }));
    const note = await screen.findByTestId('log-event-unavailable');
    expect(note).toHaveTextContent(words);
    expect(within(note).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('offers Try again when the source did not answer', async () => {
    const user = userEvent.setup();
    const load = vi
      .fn()
      .mockResolvedValueOnce({ ...VIEW, available: false, reason: 'source_unavailable', row: {}, raw: {} })
      .mockResolvedValueOnce(VIEW);
    show(load);
    const note = await screen.findByTestId('log-event-unavailable');
    await user.click(within(note).getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('log-event-facts');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('shows a failed read as an error with Try again', async () => {
    const user = userEvent.setup();
    const load = vi.fn().mockRejectedValueOnce(new Error('Network down')).mockResolvedValueOnce(VIEW);
    show(load);
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await screen.findByTestId('log-event-facts');
  });

  it('lists the fields that hold a value, in reading order', () => {
    expect(eventFacts(VIEW).map(([label]) => label)).toEqual([
      'Time',
      'Source',
      'Index',
      'Event id',
      'Source IP',
      'User',
      'Host',
      'Message',
    ]);
  });

  it('writes the event time in UTC, and an unreadable one as written', () => {
    expect(eventTimeUtc('2026-12-07T21:19:26+02:00')).toBe('2026-12-07 19:19:26 UTC');
    expect(eventTimeUtc('not a time')).toBe('not a time');
  });
});
