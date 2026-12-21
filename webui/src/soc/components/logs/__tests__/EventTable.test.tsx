/**
 * Round 19 (EVT SPEC 5.7): the one event table. Default columns, any column from the
 * registry (field columns read `fields`), the role glyph on an alert, a fixed-height row
 * with `data-testid="event-row"` and `aria-rowindex`, values as text, row keys (j, k, Enter,
 * o) announced, and the open row marked.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe, toHaveNoViolations } from 'jest-axe';

import type { LogExploreRow } from '@/lib/types-logs';
import { TooltipProvider } from '@/ui/tooltip';

import { EventTable, WINDOW_FROM } from '../EventTable';
import { DEFAULT_EVENT_COLUMNS, eventColumn, eventTableMinWidth, roleTooltip } from '../event-columns';
import { LogLevelBadge, levelTooltip } from '../LogLevelBadge';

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
  host: 'ws-0155',
  message: '<img src=x onerror=alert(1)>',
  ...over,
});

function show(props: Partial<React.ComponentProps<typeof EventTable>> = {}) {
  return render(
    <TooltipProvider>
      <EventTable rows={[row('a'), row('b', { role: 'alerts', feed_id: 'ecs-alerts', feed_label: 'Detections', level: 'high', rule: 'Port scan' })]} caption="Events" {...props} />
    </TooltipProvider>,
  );
}

describe('EventTable', () => {
  it('draws the default columns with the zone in the time header, and every value as text', () => {
    show();
    const heads = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(heads).toEqual([expect.stringMatching(/^Time \(/), 'Source', 'Level', 'Rule', 'Host', 'Message']);
    const rows = screen.getAllByTestId('event-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute('aria-rowindex', '2');
    expect(within(rows[0]).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    // The alert carries the bell, with its feed in the tooltip and "alert" for a screen reader.
    const glyph = within(rows[1]).getByTestId('event-alert-glyph');
    expect(glyph).toHaveAttribute('title', 'From the Detections feed.');
    expect(glyph).toHaveTextContent(', alert');
    expect(within(rows[0]).queryByTestId('event-alert-glyph')).toBeNull();
  });

  it('draws any registry column, a field column from fields, and Message at least 220px', () => {
    show({
      columns: ['time', 'role', 'dest_ip', 'field:event.code', 'message'],
      rows: [row('a', { dest_ip: '10.41.0.53', dest_port: 53, fields: { 'event.code': '4720' } })],
    });
    const cells = within(screen.getByTestId('event-row')).getAllByRole('cell').map((td) => td.textContent);
    expect(cells.slice(1, 4)).toEqual(['Event', '10.41.0.53:53', '4720']);
    expect(eventTableMinWidth(DEFAULT_EVENT_COLUMNS)).toBe(104 + 132 + 112 + 152 + 112 + 220);
    expect(eventColumn('field:a.b').label).toBe('a.b');
    expect(roleTooltip(row('x', { feed_id: '' }))).toBe('This source has no feeds, so its records read as events.');
  });

  it('opens a row from its time button, a click or the keys, and announces the moves', () => {
    const onOpen = vi.fn();
    show({ onOpenEvent: onOpen });
    const first = screen.getAllByRole('button', { name: /^Open event at \d\d:58:04 from Elasticsearch \(ECS logs\)$/ })[0];
    expect(screen.getAllByRole('button', { name: /^Open event at / })).toHaveLength(2);
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'j' });
    const second = screen.getAllByRole('button', { name: /^Open event at / })[1];
    expect(document.activeElement).toBe(second);
    expect(screen.getByText(/^Row 2 of 2: /)).toBeInTheDocument();
    fireEvent.keyDown(second, { key: 'o' });
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'b' }), 1);
    fireEvent.keyDown(second, { key: 'k' });
    expect(document.activeElement).toBe(first);
    fireEvent.click(screen.getAllByTestId('event-row')[0].querySelectorAll('td')[4]);
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'a' }), 0);
    // The rule link keeps its own meaning: it opens the rule, not the event.
    onOpen.mockClear();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Open rule Port scan' }), { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('marks the open row, says when there is nothing, and draws a gap row', () => {
    const { rerender } = show({ openIndex: 1, gap: { afterIndex: 0, content: '12 events between these rows are not shown.' } });
    expect(screen.getAllByTestId('event-row')[1]).toHaveAttribute('data-open');
    expect(screen.getByText('12 events between these rows are not shown.')).toBeInTheDocument();
    rerender(
      <TooltipProvider>
        <EventTable rows={[]} caption="Events" emptyText="No events in the last 24 hours." />
      </TooltipProvider>,
    );
    expect(screen.getByText('No events in the last 24 hours.')).toBeInTheDocument();
  });

  it('names days between rows, the first day only with leadingDay, and a row day when the rows span days', () => {
    // Noon UTC keeps each row on its own day in any test zone.
    const twoDays = [
      row('a', { ts: '2026-12-13T12:00:04Z', ts_ms: Date.parse('2026-12-13T12:00:04Z') }),
      row('b', { ts: '2026-12-12T12:00:09Z', ts_ms: Date.parse('2026-12-12T12:00:09Z') }),
    ];
    const days = () => Array.from(document.querySelectorAll('tr[data-day-row]')).map((tr) => tr.textContent);
    const { rerender } = show({ rows: twoDays, onOpenEvent: vi.fn() });
    expect(days()).toEqual(['12 Dec 2026']);
    expect(screen.getByRole('button', { name: /^Open event at \d\d:\d\d:04 on 13 Dec 2026 from / })).toBeInTheDocument();
    rerender(
      <TooltipProvider>
        <EventTable rows={twoDays} caption="Events" leadingDay onOpenEvent={vi.fn()} />
      </TooltipProvider>,
    );
    expect(days()).toEqual(['13 Dec 2026', '12 Dec 2026']);
    const first = screen.getByRole('button', { name: /^Open event at \d\d:\d\d:04 on 13 Dec 2026 from / });
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'j' });
    expect(screen.getByText(/^Row 2 of 2: \d\d:\d\d:09 on 12 Dec 2026, /)).toBeInTheDocument();
  });

  it('never cuts the zone out of the time header: a zone with minutes wraps instead (CON-5)', () => {
    // A viewer in Asia/Kolkata (UTC+5:30) with the Appearance zone left at Local.
    const offset = vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-330);
    try {
      show();
      const head = screen.getAllByRole('columnheader')[0];
      expect(head).toHaveTextContent('Time (UTC+5:30)');
      const label = head.querySelector('span');
      expect(label?.className).not.toMatch(/\btruncate\b/);
      expect(head.className).not.toMatch(/\bwhitespace-nowrap\b/);
      // The other headers still keep to one line.
      expect(screen.getAllByRole('columnheader')[1].querySelector('span')?.className).toMatch(/\btruncate\b/);
    } finally {
      offset.mockRestore();
    }
  });

  it('has no accessibility violations', async () => {
    const { container } = show({ onOpenEvent: vi.fn() });
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('EventTable windowing (D18)', () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      row(`r${i}`, { ts_ms: Date.parse('2026-12-13T02:58:04Z') - i * 1000, message: `event ${i}` }),
    );

  it('draws every row up to the limit, and a window with spacers above it', () => {
    const { unmount } = show({ rows: many(WINDOW_FROM) });
    expect(screen.getAllByTestId('event-row')).toHaveLength(WINDOW_FROM);
    unmount();

    render(
      <TooltipProvider>
        <EventTable rows={many(2000)} caption="Events" data-testid="win" />
      </TooltipProvider>,
    );
    const box = screen.getByTestId('win');
    expect(box).toHaveAttribute('data-windowed');
    expect(box).toHaveAttribute('data-row-count', '2000');
    expect(screen.getByRole('table', { name: 'Events' })).toHaveAttribute('aria-rowcount', '2001');
    const drawn = screen.getAllByTestId('event-row');
    expect(drawn.length).toBeGreaterThan(20);
    expect(drawn.length).toBeLessThan(120);
    expect(drawn[0]).toHaveAttribute('aria-rowindex', '2');
    // The rows not drawn are held by a spacer, hidden from assistive technology.
    const spacers = box.querySelectorAll('tr[data-spacer]');
    expect(spacers).toHaveLength(1);
    expect(spacers[0]).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws the rows the viewport reaches when the page scrolls', () => {
    render(
      <TooltipProvider>
        <EventTable rows={many(2000)} caption="Events" dayGroups={false} data-testid="win" />
      </TooltipProvider>,
    );
    const body = screen.getByTestId('win').querySelector('tbody') as HTMLElement;
    // The body's top is 30,400px above the viewport: row 800 (38px rows) is at the top.
    vi.spyOn(body, 'getBoundingClientRect').mockReturnValue({ top: -30_400, bottom: 0, left: 0, right: 0, height: 0, width: 0, x: 0, y: 0, toJSON: () => ({}) });
    const frames = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    frames.mockRestore();
    const indexes = screen.getAllByTestId('event-row').map((tr) => Number(tr.getAttribute('data-row-index')));
    expect(indexes).toContain(800);
    expect(indexes[0]).toBe(780);
    expect(screen.getByTestId('win').querySelectorAll('tr[data-spacer]')).toHaveLength(2);
  });

  it('moves the keyboard to a row that is not drawn yet and focuses it', () => {
    const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    render(
      <TooltipProvider>
        <EventTable rows={many(2000)} caption="Events" dayGroups={false} onOpenEvent={() => {}} data-testid="win" />
      </TooltipProvider>,
    );
    const drawn = screen.getAllByTestId('event-row');
    const last = drawn[drawn.length - 1];
    const index = Number(last.getAttribute('data-row-index'));
    const button = within(last).getByRole('button', { name: /^Open event at/ });
    act(() => button.focus());
    fireEvent.keyDown(button, { key: 'j' });
    const next = document.querySelector(`[data-event-open="${index + 1}"]`);
    expect(next).not.toBeNull();
    expect(document.activeElement).toBe(next);
    expect(scroll).toHaveBeenCalled();
    scroll.mockRestore();
  });
});

describe('LogLevelBadge', () => {
  it('reads the level in the one row grammar, with the raw reading on the source scale', () => {
    const { container } = render(<LogLevelBadge level="high" severity={12} scaleMax={15} />);
    expect(container).toHaveTextContent('High');
    expect(container.firstElementChild).toHaveAttribute('title', "Severity 12 on this source's 0 to 15 scale.");
    expect(levelTooltip(null)).toBeUndefined();
    render(<LogLevelBadge severity={95} />);
    expect(screen.getByText('Critical')).toBeInTheDocument();
  });
});

describe('EventTable: review fixes (EVT review)', () => {
  it('is one tab stop, and Right reaches the rule link of the row (R6)', () => {
    show({ onOpenEvent: vi.fn() });
    const opens = screen.getAllByRole('button', { name: /^Open event at / });
    expect(opens.map((b) => b.tabIndex)).toEqual([0, -1]);
    const rule = screen.getByRole('button', { name: /Port scan/ });
    expect(rule.tabIndex).toBe(-1);
    // Focusing a row makes it the keyboard's row (a state update): inside act.
    act(() => opens[1].focus());
    fireEvent.keyDown(opens[1], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(rule);
    fireEvent.keyDown(rule, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(opens[1]);
  });

  it('marks the open row without the selected wash (R4)', () => {
    show({ onOpenEvent: vi.fn(), openIndex: 1 });
    const open = screen.getAllByTestId('event-row')[1];
    expect(open).not.toHaveAttribute('data-state');
    expect(open).toHaveAttribute('aria-current', 'true');
    expect(open.className).toContain('shadow-[inset_2px_0_0_0_hsl(var(--ring))]');
  });

  it("draws no rule for an event's module, but keeps an alert's rule (R7)", () => {
    render(
      <TooltipProvider>
        <EventTable
          rows={[
            row('a', { rule: 'dns', rule_kind: 'module' }),
            row('b', { rule: 'Port scan', rule_kind: 'name', role: 'alerts' }),
            row('c', { rule: 'endpoint', rule_kind: 'module', role: 'alerts' }),
          ]}
          caption="Events"
        />
      </TooltipProvider>,
    );
    const rows = screen.getAllByTestId('event-row');
    expect(rows[0]).not.toHaveTextContent('dns');
    expect(rows[1]).toHaveTextContent('Port scan');
    expect(rows[2]).toHaveTextContent('endpoint');
  });

  it('shows a rule name and opens the rule the case counts by (review DEMO-8)', () => {
    render(
      <TooltipProvider>
        <EventTable
          rows={[
            row('a', { rule: 'Phishing then account takeover', rule_kind: 'name', rule_id: 'LP-ES-RISK-1001', role: 'alerts' }),
            row('b', { rule: 'Port scan', rule_kind: 'name', role: 'alerts' }),
          ]}
          caption="Events"
        />
      </TooltipProvider>,
    );
    // Its name holds the text it shows, then the identity it opens (WCAG 2.5.3).
    const named = screen.getByRole('button', { name: 'Open rule Phishing then account takeover (LP-ES-RISK-1001)' });
    expect(named).toHaveTextContent('Phishing then account takeover');
    expect(named.getAttribute('aria-label')).toContain(named.textContent ?? '');
    expect(named).toHaveAttribute('title', 'Phishing then account takeover (LP-ES-RISK-1001)');
    const plain = screen.getByRole('button', { name: 'Open rule Port scan' });
    expect(plain).toHaveTextContent('Port scan');
    expect(plain).toHaveAttribute('title', 'Port scan');
  });

  it('gives Level room for "Critical" and the bell, and one bell when Kind shows (R11, RC-12)', () => {
    expect(eventColumn('level').width).toBe(112);
    // Round 20 (LOGS): the Kind column (id `role`) is 100px, so "Undeclared" fits whole.
    expect(eventTableMinWidth(['time', 'source', 'role', 'level', 'rule', 'message'])).toBe(104 + 132 + 100 + 96 + 152 + 220);
    render(
      <TooltipProvider>
        <EventTable rows={[row('b', { role: 'alerts', level: 'critical' })]} columns={['time', 'role', 'level', 'message']} caption="Events" />
      </TooltipProvider>,
    );
    expect(screen.queryByTestId('event-alert-glyph')).toBeNull();
  });

  it("reads a row's level on its own ceiling when the host names none (RC-04)", () => {
    render(
      <TooltipProvider>
        <EventTable rows={[row('w', { level: undefined, severity: 12, scale_max: 15 })]} caption="Events" />
      </TooltipProvider>,
    );
    expect(screen.getAllByTestId('event-row')[0]).toHaveTextContent('Critical');
  });

  it('flashes the rows Live just added (R13)', () => {
    show({ flashKeys: new Set(['demo-elastic\u001f\u001fa']) });
    const rows = screen.getAllByTestId('event-row');
    expect(rows[0].className).toContain('motion-safe:bg-primary/10');
    expect(rows[1].className).not.toContain('motion-safe:bg-primary/10');
  });
});
