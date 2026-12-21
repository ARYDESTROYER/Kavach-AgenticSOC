/**
 * Round 19 (EVT SPEC 5.8): the one event sheet. It reads an event again through
 * `GET /api/logs/event` (or shows the record a host holds at once), shows its facts and the
 * record as a Table or JSON, every value as text; Filter for, Filter out and the pivots
 * become query text only through the one serialiser (a value it refuses leaves the action
 * disabled); its keys work on its own element and never reach a host's document listener.
 * The Round 18 `LogEventSheet` cases (loading, unavailable reasons, Try again) moved here;
 * that module is gone and every host imports `EventSheet`.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ navigate: vi.fn(), copyText: vi.fn(async () => true), logsContext: vi.fn() }));
vi.mock('@/lib/api-logs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-logs')>()),
  logsContext: h.logsContext,
}));
vi.mock('@/soc/router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/router')>()),
  useNavigateOptional: () => h.navigate,
}));
vi.mock('@/lib/clipboard', () => ({ copyText: h.copyText, default: h.copyText }));

import type { LogEventView } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';

import { EventSheet, logsOptsAround, roleAndFeed } from '../EventSheet';

const REF = { source_id: 'demo-elastic', id: 'demo-es-0007', index: 'logs-demo-ecs-events-2026.12.07' };
const VIEW: LogEventView = {
  source_id: 'demo-elastic',
  source_name: 'Elasticsearch (ECS logs)',
  id: 'demo-es-0007',
  index: 'logs-demo-ecs-events-2026.12.07',
  available: true,
  reason: null,
  ts: '2026-12-07T19:19:26Z',
  row: { source_ip: '10.20.1.23', user: 'svc_bureau', host: 'appsrv02', message: '<script>alert(1)</script>', role: 'events', feed_id: 'ecs-logs' },
  raw: {
    '@timestamp': '2026-12-07T19:19:26Z',
    source: { ip: '10.20.1.23' },
    destination: { ip: '198.51.100.77', port: 443 },
    event: { outcome: 'failure', action: 'logon' },
    message: '<img src=x>',
    process: { executable: 'C:\\Windows\\cmd.exe' },
    weird: 'line one\nline two',
  },
};

function show(props: Partial<React.ComponentProps<typeof EventSheet>> = {}) {
  const load = props.load ?? vi.fn(async () => VIEW);
  const onOpenChange = vi.fn();
  render(
    <TooltipProvider>
      <EventSheet eventRef={REF} onOpenChange={onOpenChange} load={load} {...props} />
    </TooltipProvider>,
  );
  return { load, onOpenChange };
}

const fieldRow = (path: string) => {
  const row = screen.getAllByText(path).map((el) => el.closest('[data-field-row]')).find(Boolean);
  if (!row) throw new Error(`no field row ${path}`);
  return row as HTMLElement;
};

describe('EventSheet', () => {
  it('loads, then shows the facts and the whole event as text', async () => {
    let resolve: (view: LogEventView) => void = () => undefined;
    const load = vi.fn(() => new Promise<LogEventView>((r) => (resolve = r)));
    show({ load });
    const sheet = screen.getByTestId('log-event-sheet');
    expect(within(sheet).getByRole('heading', { name: 'Event' })).toBeInTheDocument();
    expect(within(sheet).getByText('Loading the event')).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith(REF, expect.any(AbortSignal));
    resolve(VIEW);
    const facts = await within(sheet).findByTestId('log-event-facts');
    expect(facts).toHaveTextContent('Elasticsearch (ECS logs)');
    expect(facts).toHaveTextContent(/2026-12-07 \d\d:19:26/);
    expect(facts).toHaveTextContent('logs-demo-ecs-events-2026.12.07');
    expect(facts).toHaveTextContent('198.51.100.77:443');
    expect(facts).toHaveTextContent('failure');
    expect(facts).toHaveTextContent('<script>alert(1)</script>');
    expect(sheet.querySelector('script, img')).toBeNull();
    fireEvent.click(within(sheet).getByRole('radio', { name: 'JSON' }));
    expect(within(sheet).getByRole('button', { name: 'Copy JSON' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it.each([
    ['aged_out', /no longer held/],
    ['not_found', /no longer holds this event/],
  ] as const)('says why a %s event is not available', async (reason, words) => {
    show({ load: () => Promise.resolve({ ...VIEW, available: false, reason, row: {}, raw: {} }) });
    const note = await screen.findByTestId('log-event-unavailable');
    expect(note).toHaveTextContent(words);
    expect(within(note).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('offers Try again when the source did not answer, and for a failed read', async () => {
    const user = userEvent.setup();
    const load = vi
      .fn()
      .mockResolvedValueOnce({ ...VIEW, available: false, reason: 'source_unavailable', row: {}, raw: {} })
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(VIEW);
    show({ load });
    const note = await screen.findByTestId('log-event-unavailable');
    await user.click(within(note).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('log-event-facts');
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('shows a record the host holds at once, and reads it again on request', async () => {
    const user = userEvent.setup();
    const load = vi.fn(async () => VIEW);
    show({ load, initial: { row: { ...VIEW.row, ts: VIEW.ts, source_id: 'demo-elastic' }, raw: { only: 'held' } } });
    expect(await screen.findByText('held')).toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Read again from the source' }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(await screen.findAllByText('failure')).not.toHaveLength(0);
  });

  it('composes filters through the serialiser on Logs, and keeps a refused value disabled', async () => {
    const user = userEvent.setup();
    const onFilter = vi.fn();
    show({ onFilter, onAddColumn: vi.fn() });
    await screen.findByTestId('event-fields');
    await user.click(within(fieldRow('event.outcome')).getByRole('button', { name: 'Actions for event.outcome' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Filter out this value' }));
    expect(onFilter).toHaveBeenLastCalledWith('event.outcome', 'failure', 'out');
    // A value with a line break cannot be searched for.
    await user.click(within(fieldRow('weird')).getByRole('button', { name: 'Actions for weird' }));
    const item = await screen.findByRole('menuitem', { name: 'Filter for this value' });
    expect(item).toHaveAttribute('data-disabled');
    expect(within(fieldRow('weird')).getByText('This value cannot be searched for. Copy it instead.')).toBeInTheDocument();
  });

  it('opens Logs with the condition off Logs, and pivots an address in any role', async () => {
    const user = userEvent.setup();
    h.navigate.mockClear();
    show();
    await screen.findByTestId('event-fields');
    await user.click(within(fieldRow('process.executable')).getByRole('button', { name: 'Actions for process.executable' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Filter for this value' }));
    expect(h.navigate).toHaveBeenLastCalledWith(
      'logs',
      expect.objectContaining({ q: '@source:"demo-elastic" AND process.executable:"C:\\\\Windows\\\\cmd.exe"' }),
    );
    await user.click(within(fieldRow('destination.ip')).getByRole('button', { name: 'Actions for destination.ip' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Search this IP in any role' }));
    expect(h.navigate).toHaveBeenLastCalledWith('logs', { q: '@ip:"198.51.100.77"', from: 'now-7d', to: 'now' });
    expect(screen.getByRole('link', { name: 'Open in Logs' }).getAttribute('href')).toContain('ev=demo-elastic');
  });

  it('handles its keys on its own element: f, F and c on a field row, [ and ] with a host', async () => {
    const onFilter = vi.fn();
    const onAddColumn = vi.fn();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    show({ onFilter, onAddColumn, onPrev, onNext });
    await screen.findByTestId('event-fields');
    const button = within(fieldRow('event.outcome')).getByRole('button', { name: 'Actions for event.outcome' });
    button.focus();
    fireEvent.keyDown(button, { key: 'f' });
    expect(onFilter).toHaveBeenLastCalledWith('event.outcome', 'failure', 'for');
    fireEvent.keyDown(button, { key: 'F' });
    expect(onFilter).toHaveBeenLastCalledWith('event.outcome', 'failure', 'out');
    fireEvent.keyDown(button, { key: 'c' });
    expect(onAddColumn).toHaveBeenLastCalledWith('event.outcome');
    fireEvent.keyDown(button, { key: '[' });
    fireEvent.keyDown(button, { key: ']' });
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    // None of them reached the document (a host's own keys).
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outside);
  });

  it("keeps a host's page keys out: [ and / inside the sheet never reach Case Manager's document listener", async () => {
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    show({ initial: { row: { ...VIEW.row, ts: VIEW.ts }, raw: VIEW.raw } });
    const sheet = await screen.findByTestId('event-sheet-body');
    const segment = within(sheet).getByRole('radio', { name: 'Table' });
    act(() => segment.focus());
    for (const key of ['[', '/', '?', 'j', 'k']) fireEvent.keyDown(segment, { key });
    // Typing in the sheet's own search box stays there too.
    fireEvent.keyDown(within(sheet).getByRole('searchbox', { name: 'Find a field or value' }), { key: '/' });
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outside);
  });

  it('heads the sheet by the record kind and names the feed by its label (review LOGS2-X12)', async () => {
    const alert: LogEventView = {
      ...VIEW,
      row: { ...VIEW.row, role: 'alerts', record_kind: 'alert', feed_id: 'ecs-alerts', feed_label: 'Detections' },
    };
    show({ load: vi.fn(async () => alert) });
    const sheet = screen.getByTestId('log-event-sheet');
    expect(await within(sheet).findByRole('heading', { name: 'Alert' })).toBeInTheDocument();
    expect(within(sheet).getByTestId('log-event-facts')).toHaveTextContent('Alert, Detections feed');
    expect(within(sheet).queryByRole('heading', { name: 'Event' })).toBeNull();
  });

  it('heads an undeclared record "Record", never an alert or an event', async () => {
    const undeclared: LogEventView = { ...VIEW, row: { ...VIEW.row, record_kind: 'undeclared', feed_id: '' } };
    show({ load: vi.fn(async () => undeclared) });
    expect(await within(screen.getByTestId('log-event-sheet')).findByRole('heading', { name: 'Record' })).toBeInTheDocument();
  });

  it('reads role and feed in words, and builds the Logs view around an event', () => {
    expect(roleAndFeed({ id: 'a', ts: '', ts_ms: 0, source_id: 's', role: 'alerts', feed_id: 'ecs-alerts', feed_label: 'Detections' })).toBe(
      'Alert, Detections feed',
    );
    expect(roleAndFeed({ id: 'a', ts: '', ts_ms: 0, source_id: 's' })).toBe('Event');
    expect(logsOptsAround(REF, Date.UTC(2026, 11, 7, 19, 19, 26))).toEqual({
      q: '@source:"demo-elastic"',
      from: '2026-12-07T19:14:26Z',
      to: '2026-12-07T19:24:26Z',
      ev: 'demo-elastic|logs-demo-ecs-events-2026.12.07|demo-es-0007',
    });
  });
});

describe('EventSheet: review fixes (EVT review)', () => {
  const NEXT = { source_id: 'demo-elastic', id: 'demo-es-0008', index: 'logs-demo-ecs-events-2026.12.07' };
  const nextView: LogEventView = { ...VIEW, id: NEXT.id, row: { ...VIEW.row, message: 'the neighbour' }, raw: { message: 'the neighbour' } };

  it('opens a surrounding row in place where the host has no list, with a way back (RC-03)', async () => {
    const user = userEvent.setup();
    h.logsContext.mockResolvedValue({
      source_id: 'demo-elastic',
      source_name: 'Elasticsearch (ECS logs)',
      available: true,
      anchor: { id: REF.id, index: REF.index, ts: '2026-12-07T19:19:26Z', ts_ms: Date.parse('2026-12-07T19:19:26Z'), source_id: 'demo-elastic', message: 'anchor' },
      before: [],
      after: [{ id: NEXT.id, index: NEXT.index, ts: '2026-12-07T19:19:30Z', ts_ms: Date.parse('2026-12-07T19:19:30Z'), source_id: 'demo-elastic', message: 'the neighbour' }],
      before_more: false,
      after_more: false,
      same: 'source',
    });
    const load = vi.fn(async (ref: { id: string }) => (ref.id === NEXT.id ? nextView : VIEW));
    show({ load });
    const sheet = screen.getByTestId('log-event-sheet');
    await within(sheet).findByTestId('log-event-facts');
    await user.click(within(sheet).getByRole('button', { name: 'Surrounding events' }));
    await within(sheet).findByTestId('surrounding-events');
    const opens = await within(sheet).findAllByRole('button', { name: /^Open event at / });
    await user.click(opens[1]);
    await waitFor(() => expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ id: NEXT.id }), expect.any(AbortSignal)));
    expect(await within(sheet).findByTestId('log-event-facts')).toHaveTextContent('the neighbour');
    // Focus that fell with the surrounding table lands on the event's heading.
    expect(document.activeElement).toBe(within(sheet).getByRole('heading', { name: 'Event' }));
    await user.click(within(sheet).getByRole('button', { name: 'Back to the first event' }));
    await waitFor(() => expect(within(sheet).getByTestId('log-event-facts')).toHaveTextContent('<script>alert(1)</script>'));
  });

  function Host({ load }: { load: (ref: { id: string }) => Promise<LogEventView> }) {
    const refs = [REF, NEXT, { ...NEXT, id: 'demo-es-0009' }];
    const [index, setIndex] = React.useState(0);
    return (
      <TooltipProvider>
        <EventSheet
          eventRef={refs[index]}
          onOpenChange={() => undefined}
          load={load as never}
          onPrev={index > 0 ? () => setIndex(index - 1) : undefined}
          onNext={index + 1 < refs.length ? () => setIndex(index + 1) : undefined}
        />
      </TooltipProvider>
    );
  }

  it('keeps the event on screen and focus on Next while the next one loads (R5)', async () => {
    const user = userEvent.setup();
    let resolve: (view: LogEventView) => void = () => undefined;
    const load = vi.fn((ref: { id: string }) => (ref.id === NEXT.id ? new Promise<LogEventView>((r) => (resolve = r)) : Promise.resolve(VIEW)));
    render(<Host load={load} />);
    const sheet = screen.getByTestId('log-event-sheet');
    await within(sheet).findByTestId('log-event-facts');
    const next = within(sheet).getByRole('button', { name: 'Next event' });
    await user.click(next);
    expect(within(sheet).getByTestId('event-sheet-ready')).toHaveAttribute('aria-busy', 'true');
    expect(within(sheet).queryByText('Loading the event')).toBeNull();
    expect(document.activeElement).toBe(next);
    await act(async () => resolve(nextView));
    expect(within(sheet).getByTestId('log-event-facts')).toHaveTextContent('the neighbour');
  });

  it('moves with [ and ] from the Close button too (R5)', async () => {
    const load = vi.fn(async (ref: { id: string }) => (ref.id === NEXT.id ? nextView : VIEW));
    render(<Host load={load} />);
    const sheet = screen.getByTestId('log-event-sheet');
    await within(sheet).findByTestId('log-event-facts');
    const close = within(sheet).getByRole('button', { name: /close/i });
    close.focus();
    fireEvent.keyDown(close, { key: ']' });
    await waitFor(() => expect(within(sheet).getByTestId('log-event-facts')).toHaveTextContent('the neighbour'));
  });

  it('shows a rule name, opens the rule its cases count by, and names the link with both (DEMO-8)', async () => {
    const view: LogEventView = { ...VIEW, row: { ...VIEW.row, rule: 'Phishing then account takeover', role: 'alerts' } };
    show({
      load: vi.fn(async () => view),
      hint: {
        id: REF.id, ts: '', ts_ms: 0, source_id: 'demo-elastic', rule: 'Phishing then account takeover',
        rule_kind: 'name', rule_id: 'LP-ES-RISK-1001', role: 'alerts',
      },
    });
    const facts = await screen.findByTestId('log-event-facts');
    const link = within(facts).getByRole('button', {
      name: 'Open rule Phishing then account takeover (LP-ES-RISK-1001)',
    });
    expect(link).toHaveTextContent('Phishing then account takeover');
    expect(link.getAttribute('aria-label')).toContain(link.textContent ?? '');
    expect(link).toHaveAttribute('title', 'Phishing then account takeover (LP-ES-RISK-1001)');
  });

  it("names the level on the source's own scale, and a module as a module (RC-04, R7)", async () => {
    const view: LogEventView = { ...VIEW, row: { ...VIEW.row, severity: 12, level: 'critical', scale_max: 15, rule: 'endpoint' } };
    show({ load: vi.fn(async () => view), hint: { id: REF.id, ts: '', ts_ms: 0, source_id: 'demo-elastic', rule: 'endpoint', rule_kind: 'module', role: 'events' } });
    const facts = await screen.findByTestId('log-event-facts');
    expect(facts).toHaveTextContent('Critical');
    expect(facts.querySelector('[title="Severity 12 on this source\'s 0 to 15 scale."]')).not.toBeNull();
    expect(within(facts).getByText('Module')).toBeInTheDocument();
    expect(within(facts).queryByText('Rule')).toBeNull();
  });
});
