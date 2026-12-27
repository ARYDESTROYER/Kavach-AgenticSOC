/**
 * One zone spelling on screen (Round 21 UIG2-D2): the Custom range zone line, the Appearance
 * help and example line, and `TimeText`'s default record form, in a zone at offset zero in
 * winter, the same zone in summer, and a half-hour zone. These carry the signed offset cases the
 * host-zone tests no longer can (CI runs at offset zero, where the label is "UTC").
 *
 * A `*.tz.test.tsx` file runs in a child process (vitest.config.ts), so setting
 * `process.env.TZ` changes the zone `Date` uses; the first case proves the pin took.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

const mocks = {
  effective: vi.fn(),
  authMe: vi.fn().mockResolvedValue({ auth_enabled: false, authenticated: true, user: null }),
};

vi.mock('@/lib/api', () => {
  class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
      this.name = 'ApiError';
    }
  }
  return {
    ApiError,
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    api: {
      prefs: {
        effective: () => mocks.effective(),
        getUser: vi.fn(),
        putUser: vi.fn().mockResolvedValue({}),
        getOrg: vi.fn().mockResolvedValue({}),
        putOrg: vi.fn(),
        tables: { put: vi.fn() },
      },
      views: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), clone: vi.fn() },
      terminology: { get: vi.fn(), put: vi.fn() },
      getBranding: vi.fn().mockResolvedValue({}),
      auth: { me: () => mocks.authMe() },
      roles: { get: vi.fn().mockResolvedValue({ matrix: {}, rbac_enabled: false }) },
    },
  };
});

import { localZoneName } from '@/lib/time';
import type { EffectivePrefs } from '@/lib/types';
import { ThemeProvider } from '../../theme';
import { AuthProvider } from '../../auth';
import { PrefsProvider } from '../../prefs';
import { CustomizationSection } from '../CustomizationSection';
import { DEFAULT_RANGE, TimeRangePicker } from '../TimeRangePicker';
import { TimeText } from '../TimeText';

const EMPTY_EFFECTIVE: EffectivePrefs = {
  terminology: {},
  theme_mode: 'system',
  saved_views: [],
  pinned_view_ids: [],
  tables: {},
  last_list_state: {},
  misc: {},
  org: { terminology: {}, default_theme: 'system', default_saved_views: [], default_pinned_view_ids: [] },
};

const ORIGINAL_TZ = process.env.TZ;
const JAN = Date.UTC(2026, 0, 15, 12, 0);
const JUL = Date.UTC(2026, 6, 15, 12, 0);

/** Pin the zone and the clock (only `Date`: Radix and the prefs provider keep real timers). */
function at(zone: string, nowMs: number) {
  process.env.TZ = zone;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(nowMs);
}

beforeEach(() => {
  mocks.effective.mockResolvedValue({ ...EMPTY_EFFECTIVE });
});
afterEach(() => {
  vi.useRealTimers();
  process.env.TZ = 'UTC';
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const CASES = [
  { zone: 'Europe/London', now: JAN, label: 'UTC', clock: '12:00' },
  { zone: 'Europe/London', now: JUL, label: 'UTC+1', clock: '13:00' },
  { zone: 'Asia/Kolkata', now: JAN, label: 'UTC+5:30', clock: '17:30' },
] as const;

describe('the zone pin', () => {
  it('takes effect in this process (otherwise every case below proves nothing)', () => {
    at('Asia/Kolkata', JAN);
    expect(new Date().getTimezoneOffset()).toBe(-330);
  });
});

// ICU may name a zone by an older alias ("Asia/Calcutta"), so the lines are compared with the
// device zone name the Console itself reads.
describe.each(CASES)('in $zone at $label', ({ zone, now, label, clock }) => {
  it('the custom range names the zone with one spelling', () => {
    at(zone, now);
    render(<TimeRangePicker value={DEFAULT_RANGE} onChange={vi.fn()} custom zone="local" />);
    fireEvent.click(screen.getByRole('button', { name: /, time range$/ }));
    const form = screen.getByRole('form', { name: 'Custom range' });
    expect(within(form).getByTestId('custom-range-zone')).toHaveTextContent(`Times in ${localZoneName()} (${label})`);
    expect(within(form).getByTestId('custom-range-zone').textContent).not.toMatch(/UTC\+0\b/);
  });

  it('the Appearance help and its example name the same label', async () => {
    at(zone, now);
    render(
      <ThemeProvider>
        <AuthProvider>
          <PrefsProvider>
            <CustomizationSection />
          </PrefsProvider>
        </AuthProvider>
      </ThemeProvider>,
    );
    await screen.findByRole('radiogroup', { name: 'Time zone' });
    const help = document.getElementById('time-zone-help') as HTMLElement;
    expect(help.textContent).toContain(`(${localZoneName()}, ${label})`);
    expect(screen.getByTestId('time-zone-example').textContent).toMatch(new RegExp(`, ${clock} ${label.replace('+', '\\+')}$`));
  });

  it('TimeText prints the record form ending in the label', () => {
    at(zone, now);
    render(<TimeText value={now} />);
    expect(document.querySelector('time')?.textContent).toMatch(new RegExp(`, ${clock} ${label.replace('+', '\\+')}$`));
  });
});
