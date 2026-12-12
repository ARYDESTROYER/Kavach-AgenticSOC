/**
 * The Appearance preferences (Round 19 UIF, D24): table density and the viewer's zone are
 * read from `UserPrefs.misc` through one reader each, an unknown value reads as the default,
 * and `TimeText` prints in the viewer's zone with the other zone as its title.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const misc: { current: Record<string, unknown> } = { current: {} };
vi.mock('@/soc/prefs', () => ({
  useOptionalPrefs: () => ({ prefs: { misc: misc.current } }),
}));

import {
  bindTimeFormat,
  readTableDensity,
  readViewerZone,
  TABLE_DENSITY_PREF_KEY,
  TIME_ZONE_PREF_KEY,
  useTableDensity,
  useViewerZone,
} from '../appearance';
import { TimeText } from '../components/TimeText';
import { formatEventTime, localZoneName } from '@/lib/time';
import { DASH } from '@/lib/format';

const AT = '2026-12-12T21:26:31Z';

beforeEach(() => {
  misc.current = {};
});

describe('the Appearance readers', () => {
  it('use the documented keys', () => {
    expect(TABLE_DENSITY_PREF_KEY).toBe('table_density');
    expect(TIME_ZONE_PREF_KEY).toBe('time_zone');
  });
  it('read the default for an absent or unknown value', () => {
    for (const bad of [undefined, null, {}, { table_density: 'tiny' }, { table_density: 3 }]) {
      expect(readTableDensity(bad as never)).toBe('default');
    }
    for (const bad of [undefined, null, {}, { time_zone: 'Europe/London' }, { time_zone: true }]) {
      expect(readViewerZone(bad as never)).toBe('local');
    }
    expect(readTableDensity({ table_density: 'compact' })).toBe('compact');
    expect(readViewerZone({ time_zone: 'utc' })).toBe('utc');
  });
  it('bind every formatter to a zone', () => {
    const utc = bindTimeFormat('utc');
    expect(utc.eventTime(AT)).toBe('2026-12-12 21:26:31 UTC');
    expect(utc.dayTime(AT)).toBe('12 Dec 2026, 21:26 UTC');
    expect(utc.clock(AT, { seconds: false })).toBe('21:26');
    expect(utc.header('Time')).toBe('Time (UTC)');
    expect(utc.name()).toBe('UTC');
    expect(utc.range('2026-12-12T09:00:00Z', '2026-12-12T17:00:00Z')).toBe('12 Dec 2026, 09:00 to 17:00 UTC');
    expect(bindTimeFormat('local').name()).toBe(localZoneName());
  });
});

function Probe() {
  return (
    <p>
      <span data-testid="density">{useTableDensity()}</span>
      <span data-testid="zone">{useViewerZone()}</span>
    </p>
  );
}

describe('the Appearance hooks', () => {
  it('follow the stored preferences', () => {
    misc.current = { table_density: 'compact', time_zone: 'utc' };
    render(<Probe />);
    expect(screen.getByTestId('density')).toHaveTextContent('compact');
    expect(screen.getByTestId('zone')).toHaveTextContent('utc');
  });
});

describe('TimeText', () => {
  it('prints in the viewer zone, with the other zone as its title and an ISO dateTime', () => {
    misc.current = { time_zone: 'utc' };
    render(<TimeText value={AT} kind="event" />);
    const el = screen.getByText('2026-12-12 21:26:31 UTC');
    expect(el.tagName).toBe('TIME');
    expect(el).toHaveAttribute('dateTime', '2026-12-12T21:26:31.000Z');
    expect(el.getAttribute('title')).toBe(
      `In local time (${localZoneName()}): ${formatEventTime(AT, { zone: 'local' })}`,
    );
    expect(el.className).toContain('tabular-nums');
  });
  it('defaults to the local zone and a day with time', () => {
    render(<TimeText value={AT} />);
    expect(screen.getByText(/2026, \d\d:\d\d UTC[+-]\d/)).toBeInTheDocument();
  });
  it('titles a relative reading with its full instant', () => {
    misc.current = { time_zone: 'utc' };
    render(<TimeText value={Date.now() - 5 * 60_000} kind="relative" />);
    const el = screen.getByText('5m ago');
    expect(el.getAttribute('title')).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC\nIn local time/);
  });
  it('renders the dash, with no time element, for an unparseable value', () => {
    const { container } = render(<TimeText value="not a time" />);
    expect(container.textContent).toBe(DASH);
    expect(container.querySelector('time')).toBeNull();
  });
});

describe('the time module stays framework free', () => {
  it('keeps React out of @/lib/time', () => {
    const source = readFileSync(path.resolve(__dirname, '../../lib/time.ts'), 'utf8');
    expect(source).not.toMatch(/from 'react'/);
  });
});
