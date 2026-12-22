/**
 * The turns of one page's wait (Round 21, UIL L1, L3, UIL-D6, UIL-D7): one ring a view,
 * in reading order, primary first, handed to the next waiting region on the same clock.
 */
import * as React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { markRouteStart, routeStartedAt } from '../PageSkeleton';
import { RegionLoadingState, useLoadingTurn } from '../RegionLoadingState';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const presences = () =>
  Array.from(document.querySelectorAll('[data-loading-presence]')).map((el) => [
    el.getAttribute('data-testid'),
    el.getAttribute('data-loading-presence'),
  ]);

function Regions({ waiting, primary }: { waiting: Record<string, boolean>; primary?: string }) {
  return (
    <div>
      {['a', 'b', 'c'].map((id) =>
        waiting[id] ? (
          <RegionLoadingState
            key={id}
            data-testid={id}
            page="metrics"
            primary={primary === id}
            label={`Loading ${id}`}
            layout="panel"
          />
        ) : (
          <p key={id}>{id} landed</p>
        ),
      )}
    </div>
  );
}

describe('RegionLoadingState', () => {
  it('regions of one page show one ring, in reading order', () => {
    markRouteStart('metrics', 'order');
    render(<Regions waiting={{ a: true, b: true, c: true }} />);
    expect(presences()).toEqual([
      ['a', 'ring'],
      ['b', 'frame'],
      ['c', 'frame'],
    ]);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status', { name: 'Loading a' })).toBeInTheDocument();
    for (const id of ['b', 'c']) expect(screen.getByTestId(id)).toHaveAttribute('aria-hidden', 'true');
  });

  it('a primary region takes the ring first', () => {
    markRouteStart('metrics', 'primary');
    render(<Regions waiting={{ a: true, b: true, c: true }} primary="c" />);
    expect(presences()).toEqual([
      ['a', 'frame'],
      ['b', 'frame'],
      ['c', 'ring'],
    ]);
  });

  it('the next waiting region takes the ring on the same start when the ring\'s region lands', () => {
    markRouteStart('metrics', 'handover');
    const start = routeStartedAt('metrics') as number;
    const view = render(<Regions waiting={{ a: true, b: true, c: true }} />);
    act(() => {
      vi.advanceTimersByTime(700);
    });
    view.rerender(<Regions waiting={{ a: false, b: true, c: true }} />);
    expect(presences()).toEqual([
      ['b', 'ring'],
      ['c', 'frame'],
    ]);
    const status = screen.getByRole('status', { name: 'Loading b' });
    // Continued at the shared start: past its hold, it draws at once, in phase.
    expect(status).toHaveAttribute('data-loading-continued', '');
    expect(status).not.toHaveClass('loading-reveal');
    expect(parseFloat(status.style.getPropertyValue('--loading-elapsed'))).toBe(Date.now() - start);
  });

  it('a region that starts waiting after the wait closed opens its own, with the full hold', () => {
    markRouteStart('metrics', 'closed');
    const view = render(<Regions waiting={{ a: true, b: false, c: false }} />);
    view.rerender(<Regions waiting={{ a: false, b: false, c: false }} />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(routeStartedAt('metrics')).toBeUndefined();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    view.rerender(<Regions waiting={{ a: false, b: true, c: false }} />);
    const status = screen.getByRole('status', { name: 'Loading b' });
    expect(status).not.toHaveAttribute('data-loading-continued');
    expect(status).toHaveClass('loading-reveal');
    // It opened a new wait for its page, which it holds.
    expect(routeStartedAt('metrics')).toBe(Date.now());
  });

  it('continued is true only for a region that joined a wait it did not open', () => {
    const seen: Array<[string, boolean]> = [];
    function Probe({ name }: { name: string }) {
      const turn = useLoadingTurn('hunts', true);
      React.useLayoutEffect(() => {
        seen.push([name, turn.continued]);
      });
      return <div ref={turn.ref as React.Ref<HTMLDivElement>} data-presence={turn.presence} />;
    }
    // The page's wait has closed: the first region opens a new one.
    markRouteStart('hunts', 'probe');
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(routeStartedAt('hunts')).toBeUndefined();
    const first = render(<Probe name="page" />);
    expect(seen.at(-1)).toEqual(['page', false]);
    // A second region joins the wait the first opened.
    render(<Probe name="report" />);
    expect(seen.at(-1)).toEqual(['report', true]);
    first.unmount();
  });

  it('presence is final on the first committed render', () => {
    markRouteStart('metrics', 'final');
    const painted: string[] = [];
    function Watch() {
      React.useLayoutEffect(() => {
        // After every commit, before paint: the presences on screen.
        painted.push(presences().map(([id, p]) => `${id}:${p}`).join(','));
      });
      return null;
    }
    render(
      <>
        <Regions waiting={{ a: true, b: true, c: false }} primary="b" />
        <Watch />
      </>,
    );
    // Whatever React rendered first, the DOM the browser paints has the final presences.
    expect(presences()).toEqual([
      ['a', 'frame'],
      ['b', 'ring'],
    ]);
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('regions of different pages never share a wait', () => {
    markRouteStart('metrics', 'pages');
    render(
      <>
        <RegionLoadingState data-testid="on-screen" page="metrics" label="Loading metrics" />
        <RegionLoadingState data-testid="elsewhere" page="hunts" label="Loading hunts" />
      </>,
    );
    // A region of a page not on screen waits on its own, with its own ring.
    expect(screen.getByTestId('on-screen')).toHaveAttribute('data-loading-presence', 'ring');
    expect(screen.getByTestId('elsewhere')).toHaveAttribute('data-loading-presence', 'ring');
    expect(routeStartedAt('hunts')).toBeUndefined();
    const own = screen.getByRole('status', { name: 'Loading hunts' });
    expect(own).not.toHaveAttribute('data-loading-continued');
  });
});
