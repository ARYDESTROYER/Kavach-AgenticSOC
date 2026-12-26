/**
 * Round 19 (EVT SPEC 5.4): the volume chart. Stacked bars from the server's buckets, the
 * legend with counts, click a bar to read it, drag across bars to read the span, keyboard
 * (Left, Right, Shift to extend, Enter, Escape), the split control and the Explain.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { LogHistogramResult } from '@/lib/types-logs';

import { VolumeChart, intervalWords, seriesColour } from '../VolumeChart';

const RESULT: LogHistogramResult = {
  interval: '1h',
  interval_ms: 3_600_000,
  series: [
    { key: 'info', label: 'Info' },
    { key: 'high', label: 'High' },
  ],
  buckets: [0, 1, 2, 3].map((i) => ({ start_ms: i * 3_600_000, counts: { info: i + 1, high: i === 2 ? 4 : 0 } })),
  total: { count: 14, relation: 'eq' },
  window: { from_ms: 0, to_ms: 4 * 3_600_000, from_iso: '', to_iso: '', now_ms: 0 },
};

function show(props: Partial<React.ComponentProps<typeof VolumeChart>> = {}) {
  const onZoom = vi.fn();
  const onSplit = vi.fn();
  render(<VolumeChart result={RESULT} phase="ready" split="level" onSplit={onSplit} onZoom={onZoom} onRetry={vi.fn()} {...props} />);
  return { onZoom, onSplit };
}

describe('VolumeChart', () => {
  it('draws the bars and a legend with counts, and the Explain says how the bars add up', () => {
    show();
    expect(screen.getByTestId('logs-volume')).toHaveAttribute('data-ready');
    const legend = screen.getByRole('list', { name: 'Legend' });
    expect(legend).toHaveTextContent('Info10');
    expect(legend).toHaveTextContent('High4');
    // Round 21 UIG2-D15: a plain panel title, and the Explain is the caption, "one-hour bars".
    expect(screen.getByRole('heading', { level: 2, name: 'Events over time' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /one-hour bars/ })).toBeInTheDocument();
  });

  it('reads a bucket from the keyboard, and a span with Shift', () => {
    const { onZoom } = show();
    const group = screen.getByRole('group', { name: 'Events over time' });
    fireEvent.focus(group);
    fireEvent.keyDown(group, { key: 'Home' });
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    fireEvent.keyDown(group, { key: 'Enter' });
    expect(onZoom).toHaveBeenLastCalledWith(3_600_000, 7_200_000);
    fireEvent.keyDown(group, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(group, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(group, { key: 'Enter' });
    expect(onZoom).toHaveBeenLastCalledWith(3_600_000, 4 * 3_600_000);
  });

  it('reads a dragged span with the pointer', () => {
    const { onZoom } = show();
    const group = screen.getByRole('group', { name: 'Events over time' });
    group.getBoundingClientRect = () => ({ left: 0, width: 400, top: 0, height: 112, right: 400, bottom: 112, x: 0, y: 0, toJSON: () => ({}) });
    // jsdom has no PointerEvent: a mouse event of the pointer type carries clientX.
    const pointer = (type: string, clientX: number) => fireEvent(group, new MouseEvent(type, { bubbles: true, clientX, button: 0 }));
    pointer('pointerdown', 10);
    pointer('pointermove', 250);
    pointer('pointerup', 250);
    expect(onZoom).toHaveBeenLastCalledWith(0, 3 * 3_600_000);
  });

  it('switches the split, says when there is nothing and offers Try again on an error', () => {
    const { onSplit } = show();
    // Round 20 review CX-6: the split is labelled Kind, like the Kind column; the wire value stays role.
    expect(screen.queryByRole('radio', { name: 'Role' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Kind' }));
    expect(onSplit).toHaveBeenCalledWith('role');
    render(<VolumeChart result={{ ...RESULT, buckets: [{ start_ms: 0, counts: {} }] }} phase="ready" split="level" onSplit={vi.fn()} onZoom={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByText('No events in this range')).toBeInTheDocument();
    render(<VolumeChart result={null} phase="error" split="level" onSplit={vi.fn()} onZoom={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByText('The chart could not be drawn.')).toBeInTheDocument();
  });

  it('names intervals and colours series by split', () => {
    expect(intervalWords('15m')).toBe('15-minute');
    expect(intervalWords('1h')).toBe('one-hour');
    expect(seriesColour('role', 'alerts', 0)).toBe('hsl(var(--chart-2))');
    expect(seriesColour('role', 'events', 0)).toBe('hsl(var(--chart-1))');
    expect(seriesColour('role', 'undeclared', 2)).toBe('hsl(var(--chart-8))');
  });

  it('draws the Kind split with an Undeclared series and explains it by kind (review CX-6)', async () => {
    const kinds: LogHistogramResult = {
      ...RESULT,
      series: [
        { key: 'events', label: 'Events' },
        { key: 'alerts', label: 'Alerts' },
        { key: 'undeclared', label: 'Undeclared' },
      ],
      buckets: [0, 1].map((i) => ({ start_ms: i * 3_600_000, counts: { events: 0, alerts: i, undeclared: 3 } })),
      total: { count: 7, relation: 'eq' },
    };
    show({ result: kinds, split: 'role' });
    const legend = screen.getByRole('list', { name: 'Legend' });
    expect(legend).toHaveTextContent('Undeclared6');
    expect(legend).toHaveTextContent('Alerts1');
    expect(screen.getByRole('radio', { name: 'Kind' })).toHaveAttribute('aria-checked', 'true');
    // Under the Kind split the title says records (review N2): "Events" is one of its kinds.
    expect(screen.getByRole('heading', { level: 2, name: 'Records over time' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /one-hour bars/ }));
    expect(await screen.findByText(/split by kind\./)).toBeInTheDocument();
  });

  it('counts records, never events, under the Kind split, where Events is one of the kinds (review N2)', async () => {
    const undeclared: LogHistogramResult = {
      ...RESULT,
      series: [
        { key: 'events', label: 'Events' },
        { key: 'alerts', label: 'Alerts' },
        { key: 'undeclared', label: 'Undeclared' },
      ],
      buckets: [0, 1].map((i) => ({ start_ms: i * 3_600_000, counts: { events: 0, alerts: 0, undeclared: 12 } })),
      total: { count: 24, relation: 'eq' },
      window: { from_ms: 0, to_ms: 2 * 3_600_000, from_iso: '', to_iso: '', now_ms: 0 },
    };
    show({ result: undeclared, split: 'role' });
    expect(screen.queryByText(/Events over time/)).toBeNull();
    const group = screen.getByRole('group', { name: 'Records over time' });
    fireEvent.focus(group);
    const tip = screen.getByRole('status');
    expect(tip).toHaveTextContent(/: 12 records/);
    expect(tip).toHaveTextContent('Undeclared: 12');
    expect(tip).not.toHaveTextContent(/\d events/);
    fireEvent.click(screen.getByRole('button', { name: /one-hour bars/ }));
    expect(await screen.findByText(/Each bar counts the matching records/)).toBeInTheDocument();
    render(
      <VolumeChart result={{ ...undeclared, buckets: [{ start_ms: 0, counts: {} }] }} phase="ready" split="role" onSplit={vi.fn()} onZoom={vi.fn()} onRetry={vi.fn()} />,
    );
    expect(screen.getByText('No records in this range')).toBeInTheDocument();
  });

  it('keeps the Logs page noun, events, under the Level split', () => {
    show();
    const group = screen.getByRole('group', { name: 'Events over time' });
    fireEvent.focus(group);
    expect(screen.getByRole('status')).toHaveTextContent(/: 4 events/);
  });

  it('leaves a series with no records in range out of the legend and keeps the others\' colours (INT-R12)', () => {
    const swatches = () =>
      screen.getAllByRole('listitem').map((item) => ({
        text: item.textContent,
        colour: (item.querySelector('[aria-hidden]') as HTMLElement | SVGElement).getAttribute('style'),
      }));
    // The Kind split: no record in range is undeclared, so there is no "Undeclared 0".
    const kinds: LogHistogramResult = {
      ...RESULT,
      series: [
        { key: 'events', label: 'Events' },
        { key: 'alerts', label: 'Alerts' },
        { key: 'undeclared', label: 'Undeclared' },
      ],
      buckets: [0, 1].map((i) => ({ start_ms: i * 3_600_000, counts: { events: 5, alerts: i, undeclared: 0 } })),
      total: { count: 11, relation: 'eq' },
    };
    const { unmount } = render(<VolumeChart result={kinds} phase="ready" split="role" onSplit={vi.fn()} onZoom={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByRole('list', { name: 'Legend' })).not.toHaveTextContent('Undeclared');
    expect(swatches()).toEqual([
      { text: 'Events10', colour: expect.stringContaining(seriesColour('role', 'events', 0)) },
      { text: 'Alerts1', colour: expect.stringContaining(seriesColour('role', 'alerts', 1)) },
    ]);
    unmount();
    // The Source split colours by place: the third source keeps the third colour when the second is left out.
    const sources: LogHistogramResult = {
      ...RESULT,
      series: [
        { key: 's1', label: 'Firewall' },
        { key: 's2', label: 'Proxy' },
        { key: 's3', label: 'Endpoint' },
      ],
      buckets: [{ start_ms: 0, counts: { s1: 2, s2: 0, s3: 3 } }],
      total: { count: 5, relation: 'eq' },
    };
    const second = render(<VolumeChart result={sources} phase="ready" split="source" onSplit={vi.fn()} onZoom={vi.fn()} onRetry={vi.fn()} />);
    expect(seriesColour('source', 's3', 2)).not.toBe(seriesColour('source', 's3', 1));
    expect(swatches()).toEqual([
      { text: 'Firewall2', colour: expect.stringContaining(seriesColour('source', 's1', 0)) },
      { text: 'Endpoint3', colour: expect.stringContaining(seriesColour('source', 's3', 2)) },
    ]);
    const fills = Array.from(second.container.querySelectorAll('svg rect')).map((rect) => rect.getAttribute('fill'));
    expect(fills).toContain(seriesColour('source', 's3', 2));
    second.unmount();
    // A range with no records at all: no legend entries, the empty state.
    render(
      <VolumeChart
        result={{ ...kinds, buckets: kinds.buckets.map((b) => ({ ...b, counts: { events: 0, alerts: 0, undeclared: 0 } })), total: { count: 0, relation: 'eq' } }}
        phase="ready"
        split="role"
        onSplit={vi.fn()}
        onZoom={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    expect(screen.queryByRole('list', { name: 'Legend' })).toBeNull();
    expect(screen.getByTestId('logs-volume-legend')).toBeEmptyDOMElement();
    expect(screen.getByText('No records in this range')).toBeInTheDocument();
  });

  it('prints no scale over the skeleton of a first load, nor over an empty answer (R16)', () => {
    const { unmount } = render(<VolumeChart result={null} phase="loading" split="level" onSplit={vi.fn()} onZoom={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.queryByTestId('logs-volume-max')).toBeNull();
    unmount();
    show({ result: { ...RESULT, buckets: RESULT.buckets.map((b) => ({ ...b, counts: {} })), total: { count: 0, relation: 'eq' } } });
    expect(screen.queryByTestId('logs-volume-max')).toBeNull();
    expect(screen.getByText('No events in this range')).toBeInTheDocument();
  });
});

