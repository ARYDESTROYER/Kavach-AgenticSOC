/**
 * `TimeText kind="stamp"`: when a reading was taken (Round 21 UIG2-D3). Today it prints the
 * time of day and the zone, with the full instant for a screen reader; any other day it prints
 * the record form, which needs no hidden instant. With `detail` the shared tooltip carries the
 * full instant and the other-zone line, which is never empty.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const misc: { current: Record<string, unknown> } = { current: {} };
vi.mock('@/soc/prefs', () => ({
  useOptionalPrefs: () => ({ prefs: { misc: misc.current } }),
}));

import { formatDayTime, formatEventTime, localZoneName } from '@/lib/time';

import { TimeText } from '../TimeText';

const pad = (n: number) => String(n).padStart(2, '0');

beforeEach(() => {
  misc.current = { time_zone: 'utc' };
});

describe('TimeText kind="stamp"', () => {
  it('stamp kind renders the time of day with the full instant for a screen reader', () => {
    const at = Date.now();
    const d = new Date(at);
    const clock = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
    const { container } = render(<TimeText value={at} kind="stamp" />);
    const el = container.querySelector('time') as HTMLElement;
    expect(el).toHaveAttribute('data-time-kind', 'stamp');
    expect(el.firstChild?.textContent).toBe(clock);
    expect(el.querySelector('.sr-only')?.textContent).toBe(`, ${formatEventTime(at, { zone: 'utc' })}`);
    expect(el).not.toHaveAttribute('title');
    expect(el).not.toHaveAttribute('tabindex');
  });

  it('a stamp from yesterday is the record form and adds no hidden instant', () => {
    const at = Date.now() - 2 * 86_400_000;
    const { container } = render(<TimeText value={at} kind="stamp" />);
    const el = container.querySelector('time') as HTMLElement;
    expect(el.textContent).toBe(formatDayTime(at, { zone: 'utc' }));
    expect(el.querySelector('.sr-only')).toBeNull();
  });

  it('detail shows the other-zone line, never empty', async () => {
    const at = Date.now() - 2 * 86_400_000;
    const { container } = render(<TimeText value={at} kind="stamp" detail />);
    const el = container.querySelector('time') as HTMLElement;
    expect(el).toHaveAttribute('tabindex', '0');
    fireEvent.focus(el);
    const tips = await screen.findAllByText(`In local time (${localZoneName()}): ${formatEventTime(at, { zone: 'local' })}`);
    expect(tips.length).toBeGreaterThan(0);
  });

  it('missing input is the dash with no time element', () => {
    const { container } = render(<TimeText value={null} kind="stamp" />);
    expect(container.querySelector('time')).toBeNull();
    expect(container.textContent).toBe('\u2014');
  });
});
