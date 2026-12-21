/**
 * The navigation's Approvals count (Round 19 UIX SPEC 5.1): an entry-safe core that
 * loads its poller only while enabled; the poller reads `GET /api/nav/counts` at once,
 * every 60 seconds while the page is visible (never while hidden), at once on becoming
 * visible, and on `requestNavCountsRefresh()`. A server failure keeps the last value; a
 * 401 or 403 clears it and stops reading until the next enable.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ fetch: vi.fn(), loads: 0 }));

vi.mock('@/lib/api-nav', () => {
  h.loads += 1;
  return { fetchNavCounts: h.fetch };
});

import { clearNavCounts, requestNavCountsRefresh, useNavCount } from '../count';
import { NAV_COUNTS_POLL_MS } from '../poll';

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

let visibility: DocumentVisibilityState = 'visible';

function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}

/** Let the dynamic import and the first read land. */
async function settle() {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  for (let i = 0; i < 20; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  h.fetch.mockReset();
  h.fetch.mockResolvedValue({ approvals: 2 });
  clearNavCounts();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useNavCount', () => {
  it('reads nothing and returns null while disabled', async () => {
    const { result } = renderHook(() => useNavCount('approvals', false));
    await settle();
    expect(result.current).toBeNull();
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('reads once on enable and shows the count', async () => {
    const { result, unmount } = renderHook(() => useNavCount('approvals', true));
    expect(result.current).toBeNull(); // nothing before the first read
    await settle();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(2);
    unmount();
  });

  it('polls every 60 seconds while visible, never while hidden, and at once on becoming visible', async () => {
    const { unmount } = renderHook(() => useNavCount('approvals', true));
    await settle();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(NAV_COUNTS_POLL_MS).toBe(60_000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NAV_COUNTS_POLL_MS);
    });
    expect(h.fetch).toHaveBeenCalledTimes(2);
    setVisibility('hidden');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NAV_COUNTS_POLL_MS * 3);
    });
    expect(h.fetch).toHaveBeenCalledTimes(2);
    await act(async () => {
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(h.fetch).toHaveBeenCalledTimes(3);
    unmount();
  });

  it('reads once on requestNavCountsRefresh', async () => {
    const { result, unmount } = renderHook(() => useNavCount('approvals', true));
    await settle();
    h.fetch.mockResolvedValue({ approvals: 1 });
    await act(async () => {
      requestNavCountsRefresh();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(result.current).toBe(1);
    unmount();
  });

  it('keeps the last value on a server failure', async () => {
    const { result, unmount } = renderHook(() => useNavCount('approvals', true));
    await settle();
    expect(result.current).toBe(2);
    h.fetch.mockRejectedValue(new HttpError(500));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NAV_COUNTS_POLL_MS);
    });
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(result.current).toBe(2);
    unmount();
  });

  it('clears the count on a 403 and stops reading until the next enable', async () => {
    const { result, rerender, unmount } = renderHook(({ on }) => useNavCount('approvals', on), {
      initialProps: { on: true },
    });
    await settle();
    expect(result.current).toBe(2);
    h.fetch.mockRejectedValue(new HttpError(403));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NAV_COUNTS_POLL_MS);
    });
    expect(result.current).toBeNull();
    const calls = h.fetch.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NAV_COUNTS_POLL_MS * 3);
      requestNavCountsRefresh();
    });
    expect(h.fetch).toHaveBeenCalledTimes(calls);
    // The next enable starts reading again.
    h.fetch.mockResolvedValue({ approvals: 5 });
    rerender({ on: false });
    rerender({ on: true });
    await settle();
    expect(result.current).toBe(5);
    unmount();
  });

  it('clears on a 401 too', async () => {
    h.fetch.mockRejectedValue(new HttpError(401));
    const { result, unmount } = renderHook(() => useNavCount('approvals', true));
    await settle();
    expect(result.current).toBeNull();
    unmount();
  });
});
