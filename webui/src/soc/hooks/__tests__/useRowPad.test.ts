/** Round 19 (UIX SPEC 5.0): raw tables read the viewer's table density. */
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const misc = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('@/soc/prefs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/prefs')>()),
  useOptionalPrefs: () => ({ prefs: { misc: misc.current } }),
}));

import { TABLE_DENSITY_PREF_KEY } from '@/soc/appearance';
import { cn } from '@/lib/cn';
import { useRowPad } from '../useRowPad';

describe('useRowPad', () => {
  it('is empty at the default density (absent or default)', () => {
    misc.current = {};
    expect(renderHook(() => useRowPad()).result.current).toBe('');
    misc.current = { [TABLE_DENSITY_PREF_KEY]: 'default' };
    expect(renderHook(() => useRowPad()).result.current).toBe('');
  });

  it('is py-1 when compact, and wins over a cell padding when appended last', () => {
    misc.current = { [TABLE_DENSITY_PREF_KEY]: 'compact' };
    const pad = renderHook(() => useRowPad()).result.current;
    expect(pad).toBe('py-1');
    expect(cn('px-4 py-2 align-middle', pad)).toBe('px-4 align-middle py-1');
  });
});
