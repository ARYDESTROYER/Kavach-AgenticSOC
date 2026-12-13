/** Round 19 (UIX SPEC 5.0): one strip density rule, compact below 768px only. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

import { useStripDensity } from '../strip-density';

function viewport(width: number) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => {
      const max = /max-width:\s*([\d.]+)px/.exec(query);
      return {
        matches: max ? width <= Number(max[1]) : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => false),
      };
    }),
  });
}

afterEach(() => viewport(1440));

describe('useStripDensity', () => {
  it('is compact at 390px', () => {
    viewport(390);
    expect(renderHook(() => useStripDensity()).result.current).toBe('compact');
  });

  it('is comfortable from 768px', () => {
    viewport(768);
    expect(renderHook(() => useStripDensity()).result.current).toBe('comfortable');
    viewport(1440);
    expect(renderHook(() => useStripDensity()).result.current).toBe('comfortable');
  });
});
