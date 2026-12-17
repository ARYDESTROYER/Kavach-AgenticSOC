/**
 * Round 20 (LOGS SPEC 6.3, A8; CHATUI request 7): the record kind in the event views. The
 * Kind column (id `role`) reads Alert, Event or Undeclared with the one glyph set, the
 * undeclared tooltip, the alert bell on Level only for an alert, the phone list's bell, the
 * event sheet's kind line for the three kinds and an older row's words, and a log read's
 * `record_kind` carried into the explorer row.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe, toHaveNoViolations } from 'jest-axe';

import type { LogExploreRow } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';

import { EventTable } from '../EventTable';
import { EventPhoneList } from '../EventPhoneList';
import { eventColumn, eventTableMinWidth, roleTooltip } from '../event-columns';
import { eventRowFromLogRow } from '../event-fields';
import { roleAndFeed } from '../EventSheet';
import { RECORD_KIND_GLYPH, RecordKindLabel } from '../RecordKindGlyph';

expect.extend(toHaveNoViolations);

const row = (id: string, over: Partial<LogExploreRow> = {}): LogExploreRow => ({
  id,
  ts: '2026-12-13T02:58:04Z',
  ts_ms: Date.parse('2026-12-13T02:58:04Z'),
  source_id: 'demo-elastic',
  source_name: 'Elasticsearch (ECS logs)',
  role: 'events',
  feed_id: 'ecs-logs',
  feed_label: 'ECS event logs',
  level: 'info',
  severity: 5,
  message: 'a record',
  ...over,
});

const ROWS = [
  row('a', { record_kind: 'alert', role: 'alerts', feed_id: 'ecs-alerts', feed_label: 'Detections', level: 'high' }),
  row('b', { record_kind: 'event' }),
  row('c', { record_kind: 'undeclared', feed_id: 'fw', feed_label: 'Firewall' }),
  // An older row: no record_kind, its role says alerts.
  row('d', { role: 'alerts', feed_id: 'ecs-alerts', feed_label: 'Detections' }),
];

function table(columns: React.ComponentProps<typeof EventTable>['columns']) {
  return render(
    <TooltipProvider>
      <EventTable rows={ROWS} caption="Events" columns={columns} />
    </TooltipProvider>,
  );
}

describe('the Kind column', () => {
  it('is titled Kind and reads each kind with its glyph and tooltip', async () => {
    const { container } = table(['time', 'role', 'message']);
    const heads = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(heads[1]).toBe('Kind');
    const rows = screen.getAllByTestId('event-row');
    const kindCell = (index: number) => within(rows[index]).getAllByRole('cell')[1];
    expect(kindCell(0)).toHaveTextContent('Alert');
    expect(kindCell(1)).toHaveTextContent('Event');
    expect(kindCell(2)).toHaveTextContent('Undeclared');
    expect(kindCell(3)).toHaveTextContent('Alert');
    expect(kindCell(0).querySelector('[data-record-kind-glyph="alert"]')).not.toBeNull();
    expect(kindCell(1).querySelector('[data-record-kind-glyph="event"]')).not.toBeNull();
    expect(kindCell(2).querySelector('[data-record-kind-glyph="undeclared"]')).not.toBeNull();
    expect(kindCell(2).querySelector('[title]')).toHaveAttribute(
      'title',
      "Undeclared: this record's feed declares no role, so it is not known whether it is an alert or an event.",
    );
    expect(kindCell(0).querySelector('[title]')).toHaveAttribute('title', 'From the Detections feed.');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('keeps its id, so saved column lists still show it, and fits "Undeclared"', () => {
    expect(eventColumn('role').label).toBe('Kind');
    expect(eventColumn('role').width).toBe(100);
    expect(eventTableMinWidth(['time', 'source', 'role', 'level', 'rule', 'message'])).toBe(104 + 132 + 100 + 96 + 152 + 220);
    expect(eventColumn('role').text(ROWS[2], {} as never)).toBe('Undeclared');
    // A source without feeds: the kind it declares, never "reads as events" for an alert
    // (review LOGS2-R6, X8); a row of an older build keeps the sentence of before.
    expect(roleTooltip(row('x', { record_kind: 'event', feed_id: '' }))).toBe('Event from a source without feeds.');
    expect(roleTooltip(row('x', { record_kind: 'alert', feed_id: '' }))).toBe('Alert from a source without feeds.');
    expect(roleTooltip(row('x', { record_kind: undefined, feed_id: '' }))).toBe('This source has no feeds, so its records read as events.');
  });

  it('draws the bell on Level only for an alert while the Kind column is hidden', () => {
    table(['time', 'level', 'message']);
    const rows = screen.getAllByTestId('event-row');
    expect(within(rows[0]).getByTestId('event-alert-glyph')).toHaveTextContent(', alert');
    expect(within(rows[1]).queryByTestId('event-alert-glyph')).toBeNull();
    expect(within(rows[2]).queryByTestId('event-alert-glyph')).toBeNull();
    expect(within(rows[3]).getByTestId('event-alert-glyph')).toBeInTheDocument();
    expect(eventColumn('level').text(ROWS[2], { roleShown: false } as never)).toBe('info');
  });

  it('marks an alert on the phone list with the same bell, and nothing else', () => {
    render(<EventPhoneList rows={ROWS} caption="Events" onOpenEvent={() => {}} />);
    const items = screen.getAllByTestId('event-row');
    expect(items[0].querySelector('[data-record-kind-glyph="alert"]')).not.toBeNull();
    expect(within(items[0]).getByRole('button')).toHaveTextContent(', alert');
    expect(items[1].querySelector('[data-record-kind-glyph]')).toBeNull();
    expect(items[2].querySelector('[data-record-kind-glyph]')).toBeNull();
  });
});

describe('the kind line and the glyph set', () => {
  it('reads the three kinds and keeps an older row words', () => {
    expect(roleAndFeed(ROWS[0])).toBe('Alert, Detections feed');
    expect(roleAndFeed(ROWS[1])).toBe('Event, ECS event logs feed');
    expect(roleAndFeed(ROWS[2])).toBe('Record, Firewall feed (the feed declares no role)');
    expect(roleAndFeed(row('e', { record_kind: 'undeclared', feed_id: '' }))).toBe('Record (the source declares no role)');
    expect(roleAndFeed(ROWS[3])).toBe('Alert, Detections feed');
    expect(roleAndFeed({ id: 'a', ts: '', ts_ms: 0, source_id: 's' })).toBe('Event');
  });

  it('is one glyph per kind, and the label emphasises only an alert', () => {
    expect(Object.keys(RECORD_KIND_GLYPH)).toEqual(['alert', 'event', 'undeclared']);
    const { container } = render(
      <>
        <RecordKindLabel kind="alert" />
        <RecordKindLabel kind="event" label="Events" />
      </>,
    );
    const [alert, event] = Array.from(container.querySelectorAll('[data-record-kind]'));
    expect(alert).toHaveTextContent('Alert');
    expect(alert.className).toContain('text-foreground');
    expect(event).toHaveTextContent('Events');
    expect(event.className).toContain('text-muted-foreground');
  });

  it('carries a log read record_kind into the explorer row, and drops an unknown one', () => {
    expect(eventRowFromLogRow({ id: 'x', ts: '2026-12-13T02:58:04Z', source_id: 's', record_kind: 'undeclared' }).record_kind).toBe('undeclared');
    expect(eventRowFromLogRow({ id: 'x', ts: '2026-12-13T02:58:04Z', source_id: 's', record_kind: 'alerts' }).record_kind).toBeUndefined();
  });
});
