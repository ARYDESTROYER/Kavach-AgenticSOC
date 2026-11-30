/**
 * A read that was in flight while a write's answer was merged must not undo the write (the
 * 0.2.0 promotion review): `refresh()` keeps what is shown and reads again, and the read
 * that starts after the answer arrived is the one shown. So a completed step stays
 * completed, a newly attached run stays visible, and another run's change made in the
 * meantime still appears. A read with no write merged during it is taken as is, even at a
 * lower revision (a Demo re-seed restarts the revision).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ getCaseRunbooks: vi.fn() }));

vi.mock('@/lib/api-runbooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-runbooks')>();
  return { ...actual, ...api };
});

// No event stream in these tests: the hook reads only on open and on refresh().
vi.mock('../live', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../live')>();
  return { ...actual, useRunbookFrames: () => ({ live: false }) };
});

import type { CaseRunbooks } from '@/lib/types-runbooks';

import { useCaseRunbooks } from '../useCaseRunbooks';
import { completedRun, makeData, makeRun, progress } from './fixtures';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function openCase(initial: CaseRunbooks) {
  api.getCaseRunbooks.mockResolvedValueOnce(initial);
  const hook = renderHook(() => useCaseRunbooks('case-1'));
  await waitFor(() => expect(hook.result.current.data).toEqual(initial));
  return hook;
}

afterEach(() => {
  api.getCaseRunbooks.mockReset();
});

describe('useCaseRunbooks: a read in flight while a write was merged', () => {
  it('keeps a completed step when an earlier read lands after the write, then reads again', async () => {
    const { result } = await openCase(makeData([makeRun()], { revision: 3 }));

    const slow = deferred<CaseRunbooks>();
    const again = deferred<CaseRunbooks>();
    api.getCaseRunbooks.mockReturnValueOnce(slow.promise).mockReturnValueOnce(again.promise);
    let reading!: Promise<void>;
    act(() => {
      reading = result.current.refresh();
    });

    // The write succeeds while the read is in flight: the run is completed at revision 4.
    const done = completedRun();
    act(() => {
      result.current.applyUpdate({ run: done, progress: progress({ required_open: 0 }), revision: 4 });
    });
    expect(result.current.data?.revision).toBe(4);

    // The read started before the write answers with the case as it was: it is not shown,
    // and the case is read again.
    await act(async () => {
      slow.resolve(makeData([makeRun()], { revision: 3 }));
    });
    await waitFor(() => expect(api.getCaseRunbooks).toHaveBeenCalledTimes(3));
    expect(result.current.data?.runs[0].status).toBe('completed');
    expect(result.current.loading).toBe(true);

    // The read that started after the answer arrived includes the write.
    const current = makeData([done], { revision: 4 });
    await act(async () => {
      again.resolve(current);
      await reading;
    });
    expect(result.current.data).toEqual(current);
    expect(result.current.loading).toBe(false);
  });

  it('keeps a newly attached run when an earlier read lands after the attach', async () => {
    const { result } = await openCase(makeData([], { revision: 3 }));

    const slow = deferred<CaseRunbooks>();
    api.getCaseRunbooks.mockReturnValueOnce(slow.promise);
    let reading!: Promise<void>;
    act(() => {
      reading = result.current.refresh();
    });

    const attached = makeRun();
    act(() => {
      result.current.applyAttach({ run: attached, progress: progress(), revision: 4, already_attached: false } as never);
    });
    expect(result.current.data?.runs.map((r) => r.run_id)).toEqual([attached.run_id]);

    const current = makeData([attached], { revision: 4 });
    api.getCaseRunbooks.mockResolvedValueOnce(current);
    await act(async () => {
      slow.resolve(makeData([], { revision: 3 }));
      await reading;
    });

    expect(api.getCaseRunbooks).toHaveBeenCalledTimes(3);
    expect(result.current.data).toEqual(current);
  });

  it("still shows another run's change made while the read was in flight", async () => {
    const runA = makeRun({ run_id: 'run-a', revision: 7 });
    const runB = makeRun({ run_id: 'run-b', revision: 7 });
    const { result } = await openCase(makeData([runA, runB], { revision: 3 }));

    // Another analyst completes run B (revision 4); its frame starts this read.
    const slow = deferred<CaseRunbooks>();
    api.getCaseRunbooks.mockReturnValueOnce(slow.promise);
    let reading!: Promise<void>;
    act(() => {
      reading = result.current.refresh();
    });

    // This viewer's own write to run A commits at revision 5 while that read is in flight.
    const doneA = completedRun({ run_id: 'run-a' });
    act(() => {
      result.current.applyUpdate({ run: doneA, progress: progress({ required_open: 0 }), revision: 5 });
    });

    const doneB = completedRun({ run_id: 'run-b' });
    const current = makeData([doneA, doneB], { revision: 5 });
    api.getCaseRunbooks.mockResolvedValueOnce(current);
    await act(async () => {
      // The read was served at revision 4: run B completed, run A not yet.
      slow.resolve(makeData([runA, doneB], { revision: 4 }));
      await reading;
    });

    expect(result.current.data).toEqual(current);
    expect(result.current.data?.runs.map((r) => r.status)).toEqual(['completed', 'completed']);
  });

  it('takes a read with no write merged during it, even at a lower revision', async () => {
    // A Demo re-seed builds a new store: the same case comes back at a lower revision.
    const { result } = await openCase(makeData([completedRun()], { revision: 6 }));

    const reseeded = makeData([makeRun({ revision: 1 })], { revision: 1 });
    api.getCaseRunbooks.mockResolvedValueOnce(reseeded);
    await act(async () => {
      await result.current.refresh();
    });

    expect(api.getCaseRunbooks).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual(reseeded);
  });

  it('replaces what is shown with a read at the same or a newer revision', async () => {
    const { result } = await openCase(makeData([makeRun()], { revision: 3 }));

    const same = makeData([makeRun({ title: 'Same revision read' })], { revision: 3 });
    api.getCaseRunbooks.mockResolvedValueOnce(same);
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(same);

    const newer = makeData([completedRun()], { revision: 6 });
    api.getCaseRunbooks.mockResolvedValueOnce(newer);
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(newer);
  });
});
