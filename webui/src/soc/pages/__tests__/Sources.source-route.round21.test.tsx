/**
 * Opening a source page by its address (`#/sources?sourceId=<id>`) is one wait with one ring
 * (Round 21 integration review EXP-2, UIL L1 and L3). While the source page's chunk loads, the
 * Sources route draws the page's outline with "Loading the source" continuing the route's wait,
 * never an empty area; the page's own loading branch then continues the same wait.
 */
import * as React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ route: { page: 'sources', opts: { sourceId: 'es-1' } as Record<string, string> } }));

vi.mock('@/soc/router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/router')>()),
  useRoute: () => ({ page: h.route.page, opts: h.route.opts, navigate: vi.fn() }),
  useNavigateOptional: () => vi.fn(),
}));
vi.mock('../PageAccess', () => ({ PageAccess: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
// Every list read stays pending, as on a slow link.
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  const hang = () => new Promise<never>(() => undefined);
  return {
    ...actual,
    api: { ...actual.api, listConnectors: hang, listSources: hang, sourcesHealth: hang, sourcesCoverage: hang },
  };
});
vi.mock('@/lib/api-events-routing', () => ({ getEventsRouting: () => new Promise<never>(() => undefined) }));
// The source page's chunk never arrives: the route's Suspense fallback stays.
vi.mock('@/soc/sources/SourcePage', () => ({
  default: () => {
    throw new Promise<never>(() => undefined);
  },
}));

import { markRouteStart } from '@/soc/components/PageSkeleton';
import Sources from '../Sources';

let navigation = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  // The navigation to the source page opened the route's wait, as App does.
  navigation += 1;
  markRouteStart('sources', `source-route-${navigation}`);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a source page opened by its address', () => {
  it('draws the page outline and continues the route wait while its chunk loads', async () => {
    let view!: ReturnType<typeof render>;
    // The lazy import itself settles (to a page that never finishes loading).
    await act(async () => {
      view = render(<Sources />);
    });
    const frame = view.container.querySelector('[data-source-page-fallback]');
    expect(frame, 'the source page outline').not.toBeNull();
    const status = screen.getByRole('status', { name: 'Loading the source' });
    // One wait with the route outline before it: the ring keeps its phase (no new 200 ms hold).
    expect(status).toHaveAttribute('data-loading-continued', '');
    expect(frame!.contains(status)).toBe(true);
    // Never the old empty area that said only that it was busy.
    expect(view.container.querySelector('div.h-96[aria-busy="true"]:empty')).toBeNull();
  });

  it("the page's own loading branch continues the same wait", async () => {
    const { default: SourcePage } = await vi.importActual<typeof import('@/soc/sources/SourcePage')>('@/soc/sources/SourcePage');
    render(<SourcePage sourceId="es-1" sources={[]} connectors={[]} health={{}} reload={() => undefined} loading />);
    const status = screen.getByRole('status', { name: 'Loading the source' });
    expect(status).toHaveAttribute('data-loading-continued', '');
  });
});
