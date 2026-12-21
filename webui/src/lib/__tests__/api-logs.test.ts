/**
 * Round 19 (EVT review RC-02, R1): the explorer client's lanes and its 409 handling.
 *
 * Each lane ends with this page's own id, so a second tab (or a second person while
 * sign-in is off) never replaces this page's read; a `409 logs_superseded` that arrives
 * while the call's own signal is still live is sent again, never dropped silently; only a
 * 409 the page's own abort caused is dropped.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, request: h.request };
});

import { ApiError } from '../api';
import {
  LOGS_SUPERSEDED_RETRIES,
  isDroppedLogsError,
  logsCatalog,
  logsContext,
  pageLane,
  searchLogs,
} from '../api-logs';

const superseded = () =>
  new ApiError(409, 'A newer search replaced this one.', {
    detail: { code: 'logs_superseded', message: 'A newer search replaced this one.' },
  });

afterEach(() => h.request.mockReset());

describe('lanes', () => {
  it('end with this page id and stay inside the server pattern', () => {
    const lane = pageLane('chart-matched');
    expect(lane).toMatch(/^chart-matched-[a-z0-9]{6}$/);
    expect(lane).toMatch(/^[a-z][a-z0-9-]{0,23}$/);
    expect(pageLane('rows').slice(-6)).toBe(lane.slice(-6));
  });

  it('are sent on every read', async () => {
    h.request.mockResolvedValue({ rows: [] });
    await searchLogs({ q: '', lane: 'rows', sort: 'desc', size: 200 });
    expect(h.request.mock.lastCall![2].body.lane).toBe(pageLane('rows'));
    await logsCatalog();
    expect(h.request.mock.lastCall![2].query.lane).toBe(pageLane('catalog'));
    await logsContext({ source_id: 's', id: 'e' });
    expect(h.request.mock.lastCall![2].query.lane).toBe(pageLane('context'));
  });
});

describe('a 409 while the signal is live', () => {
  it('is sent again and the answer lands', async () => {
    h.request.mockRejectedValueOnce(superseded()).mockResolvedValueOnce({ rows: [{ id: 'a' }] });
    const controller = new AbortController();
    const result = await searchLogs({ q: '', lane: 'rows' }, controller.signal);
    expect(result).toEqual({ rows: [{ id: 'a' }] });
    expect(h.request).toHaveBeenCalledTimes(2);
  });

  it('is shown after its retries, never dropped', async () => {
    h.request.mockRejectedValue(superseded());
    const controller = new AbortController();
    const error = await searchLogs({ q: '', lane: 'rows' }, controller.signal).catch((e: unknown) => e);
    expect(h.request).toHaveBeenCalledTimes(LOGS_SUPERSEDED_RETRIES + 1);
    expect(isDroppedLogsError(error, controller.signal)).toBe(false);
  });

  it('is dropped once the page itself aborted the call', () => {
    const controller = new AbortController();
    controller.abort();
    expect(isDroppedLogsError(superseded(), controller.signal)).toBe(true);
  });
});
