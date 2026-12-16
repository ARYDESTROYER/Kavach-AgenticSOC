/**
 * The dock's glide (Round 20 CHATUI D7, SPEC 5.1 item 5; acceptance A6 and A33, unit).
 *
 * Between the hero and the foot the dock's OUTER box is moved with a FLIP transform (from
 * its old top to its new one, then back to none over `--motion-pane`); the composer inside
 * is never transformed. No other layout change glides, and under reduced motion no
 * transform is ever set. The movement itself is measured in a real browser (M6, M8).
 */
import * as React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DOCK_GLIDE_TRANSITION, glides, useDockGlide } from '../useDockGlide';
import type { StartLayoutKind } from '../useStartLayout';

const realMatchMedia = window.matchMedia;
let top = 300;
let reduced = false;

beforeEach(() => {
  top = 300;
  reduced = false;
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' ? reduced : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  const original = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === 'dock') return DOMRect.fromRect({ x: 0, y: top, width: 768, height: 86 });
    return original.call(this);
  });
});

afterEach(() => {
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function Dock({ layout }: { layout: StartLayoutKind }) {
  const ref = React.useRef<HTMLDivElement>(null);
  useDockGlide(ref, layout);
  return (
    <div ref={ref} data-testid="dock">
      <textarea aria-label="Message" data-testid="composer" />
    </div>
  );
}

describe('glides', () => {
  it('moves between the hero and the foot only', () => {
    expect(glides('hero', 'conversation')).toBe(true);
    expect(glides('conversation', 'hero')).toBe(true);
    expect(glides(null, 'hero')).toBe(false);
    expect(glides('hero', 'hero')).toBe(false);
    expect(glides('pending', 'conversation')).toBe(false);
    expect(glides('docked', 'conversation')).toBe(false);
    expect(glides('hero', 'docked')).toBe(false);
  });
});

describe('useDockGlide (A6, A33)', () => {
  it('sets a transform on the dock, never on the composer, then releases it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = render(<Dock layout="hero" />);
    const dock = screen.getByTestId('dock');
    const composer = screen.getByTestId('composer');
    act(() => composer.focus());
    // The first send: the dock lands 400px lower.
    top = 700;
    view.rerender(<Dock layout="conversation" />);
    // The FLIP ran: the transform went to the old place and is transitioning back to none.
    expect(dock.style.transition).toBe(DOCK_GLIDE_TRANSITION);
    expect(dock.style.transform).toBe('');
    expect(composer.style.transform).toBe('');
    expect(composer).toHaveFocus();
    // The same node throughout.
    expect(screen.getByTestId('dock')).toBe(dock);
    act(() => vi.advanceTimersByTime(600));
    expect(dock.style.transition).toBe('');
  });

  it('starts the glide from the old top (the inverted transform is set first)', () => {
    const view = render(<Dock layout="hero" />);
    const dock = screen.getByTestId('dock');
    const transforms: string[] = [];
    const style = dock.style;
    const setProperty = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'transform');
    Object.defineProperty(style, 'transform', {
      configurable: true,
      get: () => setProperty?.get?.call(style) ?? '',
      set: (value: string) => {
        transforms.push(value);
        setProperty?.set?.call(style, value);
      },
    });
    top = 700;
    view.rerender(<Dock layout="conversation" />);
    expect(transforms).toEqual(['translateY(-400px)', '']);
  });

  it('does not glide between other layouts', () => {
    const view = render(<Dock layout="docked" />);
    const dock = screen.getByTestId('dock');
    top = 700;
    view.rerender(<Dock layout="conversation" />);
    expect(dock.style.transition).toBe('');
    expect(dock.style.transform).toBe('');
  });

  it('never sets a transform under reduced motion (A33)', () => {
    reduced = true;
    const view = render(<Dock layout="hero" />);
    const dock = screen.getByTestId('dock');
    const writes: string[] = [];
    const setProperty = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'transform');
    Object.defineProperty(dock.style, 'transform', {
      configurable: true,
      get: () => setProperty?.get?.call(dock.style) ?? '',
      set: (value: string) => {
        writes.push(value);
        setProperty?.set?.call(dock.style, value);
      },
    });
    top = 700;
    view.rerender(<Dock layout="conversation" />);
    top = 300;
    view.rerender(<Dock layout="hero" />);
    expect(writes).toEqual([]);
    expect(dock.style.transition).toBe('');
  });
});
