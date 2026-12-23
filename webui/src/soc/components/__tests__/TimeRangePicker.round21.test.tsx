/**
 * The cadence trigger (Round 21 UIG2-D9): Off reads "Live off" on the trigger, the menu keeps
 * Off and Live, and every cadence's accessible name starts with the words the trigger shows
 * (WCAG 2.5.3). The last-refreshed stamp comes from `@/lib/time` (UIG2-D3).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PRESETS, REFRESH_TRIGGER_NAME, TimeRangePicker, type RefreshValue } from '../TimeRangePicker';

const CADENCES: readonly [RefreshValue, string][] = [
  ['off', 'Live off'],
  ['live', 'Live'],
  ['5s', '5 sec'],
  ['30s', '30 sec'],
  ['1m', '1 min'],
  ['5m', '5 min'],
];

function picker(refresh: RefreshValue) {
  return render(<TimeRangePicker value={PRESETS[2]} onChange={vi.fn()} refresh={refresh} onRefreshChange={vi.fn()} />);
}

describe('the cadence trigger', () => {
  it('off reads Live off on the trigger', () => {
    picker('off');
    const trigger = screen.getByRole('combobox', { name: 'Live off, auto-refresh' });
    expect(trigger).toHaveTextContent('Live off');
  });

  it('the menu keeps Off and Live', () => {
    picker('off');
    fireEvent.click(screen.getByRole('combobox', { name: 'Live off, auto-refresh' }));
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options.slice(0, 2)).toEqual(['Off', 'Live']);
    expect(options).not.toContain('Live off');
  });

  it.each(CADENCES)("every cadence's accessible name starts with its visible words (%s)", (refresh, words) => {
    picker(refresh);
    const trigger = screen.getByRole('combobox', { name: REFRESH_TRIGGER_NAME[refresh] });
    expect(trigger.textContent?.trim()).toBe(words);
    expect(REFRESH_TRIGGER_NAME[refresh].startsWith(`${words},`)).toBe(true);
    expect(REFRESH_TRIGGER_NAME[refresh]).toContain('auto-refresh');
  });

  it('the last-refreshed stamp comes from @/lib/time', () => {
    const source = readFileSync(path.resolve(__dirname, '../TimeRangePicker.tsx'), 'utf8');
    expect(source).not.toMatch(/export function formatStamp/);
    expect(source).toMatch(/formatStamp\(lastRefreshedMs, \{ zone, seconds: false \}\)/);
  });
});
