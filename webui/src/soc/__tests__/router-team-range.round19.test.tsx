/**
 * Round 19 INT (UIX 6): Team activity's range is a durable hash key, `#/team?range=<token>`,
 * holding the server window token: a preset (`today`, `yesterday`, `now-7d`, `now-30d`) or
 * two dates `A..B`. Anything else drops the query. A range change replaces the history
 * entry (a view of one page, like the Metrics tabs), so Back leaves the page.
 */
import * as React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { NavOpts } from '@/lib/types';
import { optsFromHash, pageFromHash, pageHash, RouterProvider, useRoute } from '../router';
import type { PageId } from '../nav';

function parse(hash: string): { page: PageId; opts?: NavOpts } {
  window.location.hash = hash;
  return { page: pageFromHash(), opts: optsFromHash() };
}

let route: ReturnType<typeof useRoute>;
function Probe() {
  route = useRoute();
  return null;
}

afterEach(() => {
  window.location.hash = '';
});

describe('team: range', () => {
  it.each(['today', 'yesterday', 'now-7d', 'now-30d', '2026-09-01..2026-11-30'])('round-trips %s', (range) => {
    expect(pageHash('team', { range })).toBe(`#/team?range=${encodeURIComponent(range)}`);
    expect(parse(pageHash('team', { range })).opts).toEqual({ range });
  });

  it.each(['now-8d', 'last week', '2026-09-01', '2026-9-1..2026-11-30', '2026-09-01..2026-11-30x'])('refuses %s', (range) => {
    expect(pageHash('team', { range })).toBe('#/team');
    expect(parse(`#/team?range=${encodeURIComponent(range)}`).opts).toBeUndefined();
  });

  it('is a key of Team activity only', () => {
    expect(pageHash('audit', { range: 'now-7d' })).toBe('#/audit');
  });

  it('replaces the history entry when only the range changes', () => {
    window.location.hash = '#/team';
    render(
      <RouterProvider>
        <Probe />
      </RouterProvider>,
    );
    const before = window.history.length;
    act(() => route.navigate('team', { range: 'now-7d' }));
    expect(window.location.hash).toBe('#/team?range=now-7d');
    act(() => route.navigate('team', { range: 'now-30d' }));
    expect(window.location.hash).toBe('#/team?range=now-30d');
    expect(window.history.length).toBe(before);
    expect(route.opts).toEqual({ range: 'now-30d' });
  });
});
