/**
 * The route fallback and the navigation's wait (Round 21, UIL L2 to L4, UIL-D2, UIL-D4,
 * UIL-D6): today's page outline keyed by the page id, one ring that waits 200ms, and a
 * one-shot wait that the page's first loaders continue.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe, toHaveNoViolations } from 'jest-axe';

import {
  holdRouteWait,
  markRouteStart,
  openRouteWait,
  PageSkeleton,
  routePage,
  routeStartedAt,
} from '../PageSkeleton';

expect.extend(toHaveNoViolations);

/** Run the animation frames that are due. */
const frames = (n = 1) => vi.advanceTimersByTime(17 * n);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('PageSkeleton: the route outline', () => {
  it('draws the route outline keyed by the page id', () => {
    markRouteStart('cases', 'outline');
    render(<PageSkeleton page="cases" />);
    const root = screen.getByTestId('route-loading-fallback');
    expect(root).toHaveAttribute('data-route-fallback', 'cases');
    expect(root).toHaveAttribute('aria-busy', 'true');
    expect(root).toHaveClass('route-frame');
    for (const part of ['route-frame__title', 'route-frame__strip', 'route-frame__rail']) {
      const el = root.querySelector(`.${part}`);
      expect(el, part).not.toBeNull();
      expect(el).toHaveAttribute('aria-hidden', 'true');
    }
    const main = root.querySelector('.route-frame__main') as HTMLElement;
    expect(main).toHaveAttribute('data-loading-layout', 'page');
    expect(main).toHaveClass('surface-panel');
    expect(screen.getAllByTestId('console-loading-glyph')).toHaveLength(1);
    expect(screen.getByRole('status', { name: 'Loading cases' })).toBeInTheDocument();
    // No description line, no page shape.
    expect(root.querySelector('[data-loading-shape]')).toBeNull();
    expect(screen.getByRole('status').querySelectorAll('p')).toHaveLength(1);
  });

  it('names the page as a reader reads it', () => {
    const cases: Array<[Parameters<typeof PageSkeleton>[0]['page'], string]> = [
      ['cases', 'Loading cases'],
      ['overview', 'Loading Cyber Defence Center'],
      ['chat', 'Loading chat'],
      ['inbox', 'Loading inbox'],
      ['case_manager', 'Loading Case Manager'],
      ['docs', 'Loading Help Center'],
      ['whats_new', "Loading what's new"],
    ];
    for (const [page, name] of cases) {
      const { unmount } = render(<PageSkeleton page={page} />);
      expect(screen.getByRole('status', { name })).toBeInTheDocument();
      unmount();
    }
  });

  it('takes a noun for a continued wait', () => {
    render(<PageSkeleton page="dashboards" noun="the dashboard" />);
    expect(screen.getByRole('status', { name: 'Loading the dashboard' })).toBeInTheDocument();
    expect(screen.getByTestId('route-loading-fallback')).toHaveAttribute('data-route-fallback', 'dashboards');
  });

  it('has no detectable accessibility violations', async () => {
    vi.useRealTimers();
    const { container } = render(<PageSkeleton page="docs" />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('the navigation wait', () => {
  it('continues the navigation wait and drops the hold after 200ms', () => {
    markRouteStart('metrics', 'continue');
    vi.advanceTimersByTime(5);
    const first = render(<PageSkeleton page="metrics" />);
    const early = screen.getByRole('status', { name: 'Loading metrics' });
    // Inside the hold: the reveal runs for the time left, in phase.
    expect(early).toHaveAttribute('data-loading-continued', '');
    expect(early).toHaveClass('loading-reveal');
    // The fallback holds the wait while mounted; a loader that continues it 300ms in
    // draws at once.
    vi.advanceTimersByTime(300);
    first.unmount();
    render(<PageSkeleton page="metrics" />);
    const late = screen.getByRole('status', { name: 'Loading metrics' });
    expect(late).toHaveAttribute('data-loading-continued', '');
    expect(late).not.toHaveClass('loading-reveal');
    expect(parseFloat(late.style.getPropertyValue('--loading-elapsed'))).toBeGreaterThanOrEqual(305);
  });

  it('marking is idempotent per navigation key', () => {
    const opts = { caseId: 'c-1' };
    markRouteStart('case_manager', opts);
    const start = routeStartedAt('case_manager');
    expect(start).toBeTypeOf('number');
    const release = holdRouteWait();
    vi.advanceTimersByTime(50);
    markRouteStart('case_manager', opts);
    expect(routeStartedAt('case_manager')).toBe(start);
    // A new key (another case) opens a new wait.
    markRouteStart('case_manager', { caseId: 'c-2' });
    expect(routeStartedAt('case_manager')).toBe((start as number) + 50);
    expect(routePage()).toBe('case_manager');
    release();
  });

  it('a navigation re-render with the same key keeps a wait a region opened', () => {
    const opts = { tab: 'reports' };
    markRouteStart('hunts', opts);
    frames(1);
    expect(routeStartedAt('hunts')).toBeUndefined();
    // A region of the page on screen opens its own wait and holds it.
    vi.advanceTimersByTime(300);
    openRouteWait('hunts');
    const start = routeStartedAt('hunts');
    const release = holdRouteWait();
    // The shell re-renders for another reason (a preference, the auth state): same key.
    vi.advanceTimersByTime(300);
    markRouteStart('hunts', opts);
    expect(routeStartedAt('hunts')).toBe(start);
    // A new navigation still opens a new wait.
    markRouteStart('hunts', { tab: 'leads' });
    expect(routeStartedAt('hunts')).toBe(Date.now());
    release();
  });

  it('the wait closes one frame after its last holder leaves; a loader that mounts after that holds the full 200ms', () => {
    markRouteStart('runbooks', 'close');
    const view = render(<PageSkeleton page="runbooks" />);
    vi.advanceTimersByTime(400);
    expect(routeStartedAt('runbooks')).toBeTypeOf('number');
    view.unmount();
    // Still open inside the frame, closed after it.
    expect(routeStartedAt('runbooks')).toBeTypeOf('number');
    frames(1);
    expect(routeStartedAt('runbooks')).toBeUndefined();
    expect(routePage()).toBe('runbooks');
    render(<PageSkeleton page="runbooks" />);
    const status = screen.getByRole('status', { name: 'Loading runbooks' });
    expect(status).not.toHaveAttribute('data-loading-continued');
    expect(status).toHaveClass('loading-reveal');
  });

  it('a wait no holder joins closes after one frame', () => {
    markRouteStart('audit', 'nobody');
    expect(routeStartedAt('audit')).toBeTypeOf('number');
    frames(1);
    expect(routeStartedAt('audit')).toBeUndefined();
    // A hold on a closed wait is a no-op.
    const release = holdRouteWait();
    expect(routeStartedAt('audit')).toBeUndefined();
    release();
  });

  it('a release for a replaced wait does nothing', () => {
    markRouteStart('team', 'old');
    const releaseOld = holdRouteWait();
    markRouteStart('memory', 'new');
    const releaseNew = holdRouteWait();
    releaseOld();
    frames(2);
    expect(routeStartedAt('memory')).toBeTypeOf('number');
    expect(routeStartedAt('team')).toBeUndefined();
    releaseNew();
    frames(1);
    expect(routeStartedAt('memory')).toBeUndefined();
  });
});
