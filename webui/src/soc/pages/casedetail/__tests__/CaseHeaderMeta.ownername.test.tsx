/**
 * The owner's name in the case header gives way whole (Round 18, UI/UX item 18).
 *
 * Live, a long owner name ended mid-word beside the owner's disk. The name now shows whole
 * or not at all: once its text is wider than its box it goes, the disk stays with the full
 * name as its tooltip, and it comes back on a new owner or when the strip has grown by the
 * name's width. jsdom does no layout, so the boxes are given sizes by hand.
 */
import * as React from 'react';
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';

import { useNameGivesWay } from '../CaseHeaderMeta';

function sized(el: HTMLElement, sizes: { client: number; scroll?: number }) {
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => sizes.client });
  Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => sizes.scroll ?? sizes.client });
  return el;
}

function refs(name: { client: number; scroll: number }, strip = 400) {
  const nameRef = { current: sized(document.createElement('span'), name) } as React.RefObject<HTMLElement | null>;
  const stripRef = { current: sized(document.createElement('div'), { client: strip }) } as React.RefObject<HTMLElement | null>;
  return { nameRef, stripRef };
}

describe('useNameGivesWay: the owner name shows whole or not at all', () => {
  it('keeps a name that fits', () => {
    const { nameRef, stripRef } = refs({ client: 120, scroll: 120 });
    const { result } = renderHook(() => useNameGivesWay(nameRef, stripRef, 'ana'));
    expect(result.current).toBe(false);
  });

  it('hides a name that would show cut, and shows a new owner again', () => {
    const name = { client: 80, scroll: 210 };
    const { nameRef, stripRef } = refs(name);
    const { result, rerender } = renderHook(({ owner }) => useNameGivesWay(nameRef, stripRef, owner), {
      initialProps: { owner: 'maximilian.alexander-worthington@soc.example.org' },
    });
    expect(result.current).toBe(true);
    // A new, short owner: shown and measured again.
    name.client = 60;
    name.scroll = 60;
    rerender({ owner: 'ana' });
    expect(result.current).toBe(false);
  });

  it('never hides in a layout that does not measure (no boxes)', () => {
    const { nameRef, stripRef } = refs({ client: 0, scroll: 0 });
    const { result } = renderHook(() => useNameGivesWay(nameRef, stripRef, 'someone'));
    expect(result.current).toBe(false);
  });
});
