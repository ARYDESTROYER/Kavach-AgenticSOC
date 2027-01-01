/**
 * TimeRangePicker v2 (Round 19 UIF, sweep finding 1): one chrome, calendar ranges rounded in
 * the viewer's zone (weeks start on Monday), a Custom absolute range that names its zone and
 * emits ISO bounds, and the auto-refresh trigger led by its icon. The new sections are
 * opt-in, so a page that maps picks onto its own windows keeps working.
 */
import type * as React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const misc: { current: Record<string, unknown> } = { current: {} };
vi.mock('@/soc/prefs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/prefs')>()),
  useOptionalPrefs: () => ({ prefs: { misc: misc.current } }),
}));

import {
  CALENDAR_PRESETS,
  DEFAULT_RANGE,
  PRESETS,
  TimeRangePicker,
  labelForRange,
  parseDateMath,
  parseRange,
  resolveRange,
  shortLabelForRange,
  shortRangeLabel,
  type TimeRange,
} from '../TimeRangePicker';
import { localZoneName } from '@/lib/time';

// Saturday 12 Dec 2026, 21:26:31 UTC.
const NOW = Date.parse('2026-12-12T21:26:31Z');
const iso = (ms: number | null) => new Date(ms as number).toISOString();

beforeEach(() => {
  misc.current = {};
});

afterEach(() => {
  vi.useRealTimers();
});

describe('calendar date math in a zone', () => {
  it('rounds days, Monday weeks and months in UTC', () => {
    expect(iso(parseDateMath('now/d', NOW, 'utc'))).toBe('2026-12-12T00:00:00.000Z');
    expect(iso(parseDateMath('now-1d/d', NOW, 'utc'))).toBe('2026-12-11T00:00:00.000Z');
    expect(iso(parseDateMath('now/w', NOW, 'utc'))).toBe('2026-12-07T00:00:00.000Z');
    expect(iso(parseDateMath('now-1w/w', NOW, 'utc'))).toBe('2026-11-30T00:00:00.000Z');
    expect(iso(parseDateMath('now/M', NOW, 'utc'))).toBe('2026-12-01T00:00:00.000Z');
    expect(iso(parseDateMath('now-1M/M', NOW, 'utc'))).toBe('2026-11-01T00:00:00.000Z');
    expect(iso(parseDateMath('now/h', NOW, 'utc'))).toBe('2026-12-12T21:00:00.000Z');
    expect(iso(parseDateMath('now/m', NOW, 'utc'))).toBe('2026-12-12T21:26:00.000Z');
  });
  it('rounds in the local zone by default', () => {
    const local = new Date(NOW);
    expect(parseDateMath('now/d', NOW)).toBe(new Date(local.getFullYear(), local.getMonth(), local.getDate()).getTime());
    expect(new Date(parseDateMath('now/w', NOW) as number).getDay()).toBe(1);
  });
  it('resolves each calendar range to its window', () => {
    const windows = CALENDAR_PRESETS.map((p) => {
      const { fromMs, toMs } = resolveRange(p, NOW, 'utc');
      return [p.label, iso(fromMs), iso(toMs)];
    });
    expect(windows).toEqual([
      ['Today', '2026-12-12T00:00:00.000Z', '2026-12-12T21:26:31.000Z'],
      ['Yesterday', '2026-12-11T00:00:00.000Z', '2026-12-12T00:00:00.000Z'],
      ['This week', '2026-12-07T00:00:00.000Z', '2026-12-12T21:26:31.000Z'],
      ['Last week', '2026-11-30T00:00:00.000Z', '2026-12-07T00:00:00.000Z'],
      ['This month', '2026-12-01T00:00:00.000Z', '2026-12-12T21:26:31.000Z'],
    ]);
  });
  it('still refuses a malformed expression', () => {
    expect(parseDateMath('now/x', NOW)).toBeNull();
    expect(parseDateMath('now-1M/Mx', NOW)).toBeNull();
  });
});

describe('labels', () => {
  it('names calendar ranges and absolute windows from a link', () => {
    expect(labelForRange('now/w', 'now')).toBe('This week');
    expect(labelForRange('2026-12-12T09:00:00Z', '2026-12-12T17:00:00Z', PRESETS, 'utc')).toBe(
      '12 Dec 2026, 09:00 to 17:00 UTC',
    );
    expect(labelForRange('2026-12-12T09:00:00Z', 'now', PRESETS, 'utc')).toBe('Since 12 Dec 2026, 09:00 UTC');
    expect(parseRange('from=now-1d%2Fd&to=now%2Fd').label).toBe('Yesterday');
    expect(labelForRange('now-3h', 'now')).toContain('now-3h');
  });
  it('shortens only a counted unit for a page header', () => {
    expect(shortRangeLabel('Last 24 hours')).toBe('Last 24h');
    expect(shortRangeLabel('Last 7 days')).toBe('Last 7d');
    expect(shortRangeLabel('Last 1 hour')).toBe('Last 1h');
    expect(shortRangeLabel('Last week')).toBe('Last week');
    expect(shortRangeLabel('This month')).toBe('This month');
  });
});

describe('one chrome', () => {
  it('draws the same quiet control for both chrome values, never the mono face', () => {
    for (const chrome of ['default', 'command'] as const) {
      const { unmount } = render(<TimeRangePicker value={DEFAULT_RANGE} onChange={vi.fn()} chrome={chrome} />);
      const trigger = screen.getByRole('button', { name: /, time range$/ });
      expect(trigger.className).not.toMatch(/\bfont-mono\b/);
      expect(trigger).toHaveClass('bg-transparent', 'border-input', 'text-foreground');
      expect(trigger.querySelector('span')).toHaveClass('tabular-nums');
      unmount();
    }
  });
  it('leads the auto-refresh trigger with its icon, and Live with its pulse only', () => {
    const { rerender } = render(
      <TimeRangePicker value={DEFAULT_RANGE} onChange={vi.fn()} refresh="30s" onRefreshChange={vi.fn()} />,
    );
    const trigger = screen.getByRole('combobox', { name: '30 sec, auto-refresh every 30 seconds' });
    const icon = trigger.querySelector('[data-refresh-icon]');
    expect(icon).not.toBeNull();
    expect(icon?.nextSibling?.textContent ?? trigger.textContent).toContain('30 sec');
    rerender(<TimeRangePicker value={DEFAULT_RANGE} onChange={vi.fn()} refresh="live" onRefreshChange={vi.fn()} />);
    const live = screen.getByRole('combobox', { name: 'Live, auto-refresh' });
    expect(live.querySelector('[data-refresh-icon]')).toBeNull();
  });
});

describe('the calendar section', () => {
  it('is off unless a page asks for it', () => {
    render(<TimeRangePicker value={DEFAULT_RANGE} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /, time range$/ }));
    expect(screen.queryByRole('group', { name: 'Calendar ranges' })).toBeNull();
    expect(screen.queryByRole('form', { name: 'Custom range' })).toBeNull();
  });
  it('offers Today to This month and emits the picked range', () => {
    const onChange = vi.fn();
    render(<TimeRangePicker value={CALENDAR_PRESETS[0]} onChange={onChange} calendar />);
    fireEvent.click(screen.getByRole('button', { name: 'Today, time range' }));
    const group = screen.getByRole('group', { name: 'Calendar ranges' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Today',
      'Yesterday',
      'This week',
      'Last week',
      'This month',
    ]);
    expect(within(group).getByRole('button', { name: 'Today' })).toHaveAttribute('aria-current', 'true');
    fireEvent.click(within(group).getByRole('button', { name: 'Last week' }));
    expect(onChange).toHaveBeenCalledWith({ from: 'now-1w/w', to: 'now/w', label: 'Last week' });
  });
});

describe("the Custom range in days mode (Round 19 UIX, custom='days')", () => {
  function openDays(value: TimeRange = DEFAULT_RANGE) {
    const onChange = vi.fn();
    render(<TimeRangePicker value={value} onChange={onChange} custom="days" zone="utc" />);
    fireEvent.click(screen.getByRole('button', { name: /, time range$/ }));
    const form = screen.getByRole('form', { name: 'Custom range' });
    return { onChange, form };
  }
  const set = (form: HTMLElement, name: string, value: string) =>
    fireEvent.change(within(form).getByLabelText(name), { target: { value } });

  it('shows a date per end and no time fields, and says it counts whole days', () => {
    const { form } = openDays();
    expect(within(form).getByLabelText('From date')).toBeInTheDocument();
    expect(within(form).getByLabelText('To date')).toBeInTheDocument();
    expect(within(form).queryByLabelText('From time')).toBeNull();
    expect(within(form).queryByLabelText('To time')).toBeNull();
    expect(within(form).getByTestId('custom-range-zone')).toHaveTextContent('Whole days');
  });
  it('emits the start of the From day and the start of the day after the To day', () => {
    const { onChange, form } = openDays();
    set(form, 'From date', '2026-11-01');
    set(form, 'To date', '2026-11-30');
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(onChange).toHaveBeenCalledWith({
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-12-01T00:00:00.000Z',
      label: '1 Nov to 30 Nov 2026',
      shortLabel: undefined,
    });
  });
  it('takes one day as the same date at both ends', () => {
    const { onChange, form } = openDays();
    set(form, 'From date', '2026-11-30');
    set(form, 'To date', '2026-11-30');
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(onChange.mock.calls[0][0]).toMatchObject({ from: '2026-11-30T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z', label: '30 Nov 2026' });
  });
  it('refuses a start after the end with its own sentence', () => {
    const { onChange, form } = openDays();
    set(form, 'From date', '2026-11-30');
    set(form, 'To date', '2026-11-01');
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(within(form).getByText('The start must be on or before the end.')).toBeInTheDocument();
  });
  it('shows the last day of a days window in the To field', () => {
    const { form } = openDays({ from: '2026-11-01T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z', label: 'x' });
    expect(within(form).getByLabelText('From date')).toHaveValue('2026-11-01');
    expect(within(form).getByLabelText('To date')).toHaveValue('2026-11-30');
    expect(form).toHaveAttribute('aria-current', 'true');
  });
});

describe('the Custom range', () => {
  function openCustom(props: Partial<React.ComponentProps<typeof TimeRangePicker>> = {}) {
    const onChange = vi.fn();
    render(<TimeRangePicker value={DEFAULT_RANGE} onChange={onChange} custom zone="utc" {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /, time range$/ }));
    const form = screen.getByRole('form', { name: 'Custom range' });
    return { onChange, form };
  }
  const set = (form: HTMLElement, name: string, value: string) =>
    fireEvent.change(within(form).getByLabelText(name), { target: { value } });

  it('names the zone the fields are in', () => {
    const { form } = openCustom();
    expect(within(form).getByTestId('custom-range-zone')).toHaveTextContent('Times in UTC');
  });
  it('names the device zone and offset in the local zone', () => {
    const { form } = openCustom({ zone: 'local' });
    const escaped = localZoneName().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    expect(within(form).getByTestId('custom-range-zone').textContent).toMatch(
      new RegExp(`^Times in ${escaped} \\(UTC([+-]\\d+(:\\d\\d)?)?\\)$`),
    );
  });
  it('takes the viewer zone from Appearance when no zone is given', () => {
    misc.current = { time_zone: 'utc' };
    render(<TimeRangePicker value={DEFAULT_RANGE} onChange={vi.fn()} custom />);
    fireEvent.click(screen.getByRole('button', { name: /, time range$/ }));
    expect(screen.getByTestId('custom-range-zone')).toHaveTextContent('Times in UTC');
  });
  it('emits ISO bounds with a zone-named label and a phone short form', () => {
    const { onChange, form } = openCustom();
    set(form, 'From date', '2026-12-10');
    set(form, 'From time', '09:00');
    set(form, 'To date', '2026-12-12');
    set(form, 'To time', '17:30');
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(onChange).toHaveBeenCalledWith({
      from: '2026-12-10T09:00:00.000Z',
      to: '2026-12-12T17:30:00.000Z',
      label: '10 Dec, 09:00 to 12 Dec 2026, 17:30 UTC',
      shortLabel: '10 to 12 Dec, UTC',
    });
    expect(screen.queryByRole('form', { name: 'Custom range' })).toBeNull();
  });
  it('refuses a start that is not before the end, with the error tied to the fields', () => {
    const { onChange, form } = openCustom();
    set(form, 'From date', '2026-12-12');
    set(form, 'From time', '18:00');
    set(form, 'To date', '2026-12-12');
    set(form, 'To time', '09:00');
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(within(form).getByText('The start must be before the end.')).toBeInTheDocument();
    const date = within(form).getByLabelText('From date');
    expect(date).toHaveAttribute('aria-invalid', 'true');
    expect(date).toHaveAccessibleDescription('The start must be before the end.');
  });
  it('refuses a missing field', () => {
    const { onChange, form } = openCustom();
    set(form, 'To date', '');
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(within(form).getByText('Enter a valid date and time for both ends.')).toBeInTheDocument();
  });
  it('starts from the current window and marks an absolute value as custom', () => {
    const range: TimeRange = {
      from: '2026-12-10T09:00:00.000Z',
      to: '2026-12-12T17:30:00.000Z',
      label: '10 Dec, 09:00 to 12 Dec 2026, 17:30 UTC',
    };
    render(<TimeRangePicker value={range} onChange={vi.fn()} custom zone="utc" />);
    const trigger = screen.getByRole('button', { name: `${range.label}, time range` });
    expect(trigger).toHaveAttribute('data-range-custom', 'true');
    fireEvent.click(trigger);
    const form = screen.getByRole('form', { name: 'Custom range' });
    expect(within(form).getByLabelText('From date')).toHaveValue('2026-12-10');
    expect(within(form).getByLabelText('From time')).toHaveValue('09:00');
    expect(within(form).getByLabelText('To date')).toHaveValue('2026-12-12');
    expect(within(form).getByLabelText('To time')).toHaveValue('17:30');
  });
  it('marks itself current, in words and for assistive technology, while its window is on the trigger (UIF-D10)', () => {
    const range = parseRange('from=2026-12-10T09:00:00.000Z&to=2026-12-12T17:30:00.000Z', PRESETS, DEFAULT_RANGE, 'utc');
    render(<TimeRangePicker value={range} onChange={vi.fn()} custom zone="utc" />);
    fireEvent.click(screen.getByRole('button', { name: /, time range$/ }));
    const form = screen.getByRole('form', { name: 'Custom range' });
    expect(form).toHaveAttribute('aria-current', 'true');
    expect(within(form).getByText('Current')).toBeInTheDocument();
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1);
  });
  it('is not current while a quick range is', () => {
    render(<TimeRangePicker value={DEFAULT_RANGE} onChange={vi.fn()} custom zone="utc" />);
    fireEvent.click(screen.getByRole('button', { name: /, time range$/ }));
    const form = screen.getByRole('form', { name: 'Custom range' });
    expect(form).not.toHaveAttribute('aria-current');
    expect(within(form).queryByText('Current')).toBeNull();
  });
});

describe('the current range marker (UIF-D10)', () => {
  it('carries the menus\' 3:1 leading rule on the current row, not the bare wash alone', () => {
    render(<TimeRangePicker value={CALENDAR_PRESETS[1]} onChange={vi.fn()} calendar />);
    fireEvent.click(screen.getByRole('button', { name: /, time range$/ }));
    const current = within(screen.getByRole('group', { name: 'Calendar ranges' })).getByRole('button', {
      name: 'Yesterday',
    });
    expect(current).toHaveAttribute('aria-current', 'true');
    expect(current).toHaveAttribute('data-selected', 'true');
    expect(current).toHaveClass('menu-highlight', 'relative');
    const other = within(screen.getByRole('group', { name: 'Calendar ranges' })).getByRole('button', { name: 'Today' });
    expect(other).not.toHaveAttribute('data-selected');
  });
  it('names each group by its visible heading', () => {
    render(<TimeRangePicker value={DEFAULT_RANGE} onChange={vi.fn()} calendar />);
    fireEvent.click(screen.getByRole('button', { name: /, time range$/ }));
    for (const name of ['Quick ranges', 'Calendar ranges']) {
      const group = screen.getByRole('group', { name });
      const heading = document.getElementById(group.getAttribute('aria-labelledby') as string);
      expect(heading?.textContent?.trim()).toBe(name);
    }
  });
});

describe('the phone label of an absolute window (UIF-D7)', () => {
  it('is short, keeps the zone, and is the same from a link as from Apply', () => {
    // These windows are in this year, so the short forms drop the year the full labels keep:
    // the clock is this file's NOW (only `Date`).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    expect(shortLabelForRange('2026-12-10T09:00:00.000Z', '2026-12-12T17:30:00.000Z', 'utc')).toBe('10 to 12 Dec, UTC');
    expect(shortLabelForRange('2026-12-12T09:00:00.000Z', '2026-12-12T17:30:00.000Z', 'utc')).toBe(
      '12 Dec, 09:00 to 17:30 UTC',
    );
    expect(shortLabelForRange('now-24h', 'now', 'utc')).toBeUndefined();
    const linked = parseRange('from=2026-12-10T09:00:00.000Z&to=2026-12-12T17:30:00.000Z', PRESETS, DEFAULT_RANGE, 'utc');
    expect(linked).toEqual({
      from: '2026-12-10T09:00:00.000Z',
      to: '2026-12-12T17:30:00.000Z',
      label: '10 Dec, 09:00 to 12 Dec 2026, 17:30 UTC',
      shortLabel: '10 to 12 Dec, UTC',
    });
    expect(parseRange('from=2026-12-12T09:00:00.000Z&to=now', PRESETS, DEFAULT_RANGE, 'utc').shortLabel).toMatch(
      /^Since 12 Dec(?: 2026)?, 09:00 UTC$/,
    );
    expect(parseRange('from=now-24h&to=now').shortLabel).toBeUndefined();
    expect(parseRange('from=now-1d%2Fd&to=now%2Fd').shortLabel).toBeUndefined();
  });
});

describe('the last-refreshed stamp (UIF-D12)', () => {
  // The formatter itself moved to `@/lib/time` (Round 21 UIG2-D3); its cases, the old
  // "09:05 UTC" one among them, are in lib/__tests__/time.spelling.tz.test.ts.
  it('follows the viewer zone on the picker', () => {
    misc.current = { time_zone: 'utc' };
    // A refresh taken now is today, so the stamp is the time of day without seconds.
    const at = Date.now();
    const d = new Date(at);
    const clock = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    render(<TimeRangePicker value={DEFAULT_RANGE} onChange={vi.fn()} lastRefreshedMs={at} />);
    expect(screen.getByText(`· ${clock} UTC`)).toBeInTheDocument();
  });
});
