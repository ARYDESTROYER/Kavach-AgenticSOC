/**
 * A read that started before a write must not undo the write (the 0.2.0 promotion review):
 * `refresh()` drops an answer whose case revision is older than the revision shown, so a
 * completed step stays completed and a newly attached run stays visible. A read at the
 * same or a newer revision still replaces what is shown.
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

describe('useCaseRunbooks: a read older than a merged write', () => {
  it('keeps a completed step when an earlier read lands after the write', async () => {
    const { result } = await openCase(makeData([makeRun()], { revision: 3 }));

    const slow = deferred<CaseRunbooks>();
    api.getCaseRunbooks.mockReturnValueOnce(slow.promise);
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

    // The read started before the write answers with the case as it was.
    await act(async () => {
      slow.resolve(makeData([makeRun()], { revision: 3 }));
      await reading;
    });

    expect(result.current.data?.revision).toBe(4);
    expect(result.current.data?.runs[0].status).toBe('completed');
    expect(result.current.data?.runs[0].revision).toBe(done.revision);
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

    await act(async () => {
      slow.resolve(makeData([], { revision: 3 }));
      await reading;
    });

    expect(result.current.data?.revision).toBe(4);
    expect(result.current.data?.runs.map((r) => r.run_id)).toEqual([attached.run_id]);
  });

  it('still replaces what is shown with a read at the same or a newer revision', async () => {
    const { result } = await openCase(makeData([makeRun()], { revision: 3 }));

    // Same revision: the read is current, so it is taken as is.
    const same = makeData([makeRun({ title: 'Same revision read' })], { revision: 3 });
    api.getCaseRunbooks.mockResolvedValueOnce(same);
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(same);

    // Newer revision (another person's write or a background lookup): it replaces.
    const newer = makeData([completedRun()], { revision: 6 });
    api.getCaseRunbooks.mockResolvedValueOnce(newer);
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(newer);
  });
});
