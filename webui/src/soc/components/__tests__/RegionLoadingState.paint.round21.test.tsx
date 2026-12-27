/**
 * The first painted frame of regions that mount together (Round 21, UIL L1, SPEC 6.5 item
 * 4): the reading order is settled in the layout phase, so no frame is painted with every
 * region drawing the ring. Its own file, so no earlier test's root shares its scheduler.
 */
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { holdRouteWait, markRouteStart } from '../PageSkeleton';
import { RegionLoadingState } from '../RegionLoadingState';

const presences = () =>
  Array.from(document.querySelectorAll('[data-loading-presence]')).map((el) => [
    el.getAttribute('data-testid'),
    el.getAttribute('data-loading-presence'),
  ]);

function Regions({ waiting }: { waiting: Record<string, boolean> }) {
  return (
    <div>
      {['a', 'b', 'c'].map((id) =>
        waiting[id] ? (
          <RegionLoadingState key={id} data-testid={id} page="metrics" label={`Loading ${id}`} layout="panel" />
        ) : null,
      )}
    </div>
  );
}

describe('RegionLoadingState before paint', () => {
  it('regions mounted in one commit show one ring at the end of that task, before any paint', async () => {
    // A real root without act: the DOM at the end of the commit task is what a browser may
    // paint. A passive-effect subscription would leave every region its first-render ring.
    const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const actEnv = g.IS_REACT_ACT_ENVIRONMENT;
    g.IS_REACT_ACT_ENVIRONMENT = false;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    markRouteStart('metrics', 'end-of-task');
    const release = holdRouteWait();
    try {
      // Past the hold, as on a hand-over from the route fallback: every ring would draw.
      await new Promise((r) => setTimeout(r, 250));
      const seen: string[] = [];
      function Watch() {
        React.useLayoutEffect(() => {
          queueMicrotask(() => seen.push(presences().map(([id, p]) => `${id}:${p}`).join(',')));
        }, []);
        return null;
      }
      root.render(
        <>
          <Regions waiting={{ a: true, b: true, c: true }} />
          <Watch />
        </>,
      );
      await new Promise((r) => setTimeout(r, 50));
      expect(seen[0]).toBe('a:ring,b:frame,c:frame');
      expect(host.querySelectorAll('[role="status"]')).toHaveLength(1);
    } finally {
      release();
      root.unmount();
      host.remove();
      g.IS_REACT_ACT_ENVIRONMENT = actEnv;
    }
  });

});
