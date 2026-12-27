import { afterEach, describe, expect, it, vi } from 'vitest';

import { mergeSeen, writeMarker } from '../marker';
import { readSeenMirror, seenMirrorKey, writeSeenMirror } from '../storage';

afterEach(() => {
  window.localStorage.clear();
});

describe('mergeSeen', () => {
  it('replaces any version of the same tour, keeps last positions and the newest 30', () => {
    expect(mergeSeen(['console.1', 'logs.1', 'console.1'], 'chat.1')).toEqual(['logs.1', 'console.1', 'chat.1']);
    expect(mergeSeen(['console.1', 'logs.1'], 'console.2')).toEqual(['logs.1', 'console.2']);
    expect(mergeSeen(['bad', 7 as unknown as string, 'logs.1'], 'chat.1')).toEqual(['logs.1', 'chat.1']);
    const many = Array.from({ length: 40 }, (_, i) => `tour${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}.1`);
    const merged = mergeSeen(many, 'console.1');
    expect(merged).toHaveLength(30);
    expect(merged[29]).toBe('console.1');
  });
});

describe('writeMarker', () => {
  const base = { id: 'logs', version: 1, username: 'ana', sessionSeen: ['chat.1'] };

  it('reads the account first and merges an entry another tab saved', async () => {
    const patchMisc = vi.fn(async () => true);
    const saved = await writeMarker({ ...base, loaded: true, patchMisc, readSeen: async () => ['console.1'] });
    expect(saved).toBe(true);
    expect(patchMisc).toHaveBeenCalledWith({ tours_seen: ['console.1', 'chat.1', 'logs.1'] });
  });

  it('keeps the marker in this browser when the preferences were not read', async () => {
    const patchMisc = vi.fn(async () => true);
    const readSeen = vi.fn(async () => []);
    expect(await writeMarker({ ...base, loaded: false, patchMisc, readSeen })).toBe(false);
    expect(readSeen).not.toHaveBeenCalled();
    expect(patchMisc).not.toHaveBeenCalled();
    expect(readSeenMirror('ana')).toEqual(['logs.1']);
  });

  it('keeps the marker in this browser when the fresh read fails', async () => {
    const patchMisc = vi.fn(async () => true);
    expect(await writeMarker({ ...base, loaded: true, patchMisc, readSeen: async () => null })).toBe(false);
    expect(patchMisc).not.toHaveBeenCalled();
    expect(readSeenMirror('ana')).toEqual(['logs.1']);
  });

  it('merges the browser copy into the next save and clears it, or keeps it when the save fails', async () => {
    writeSeenMirror('ana', ['hunts.1']);
    const ok = vi.fn(async () => true);
    await writeMarker({ ...base, loaded: true, patchMisc: ok, readSeen: async () => [] });
    expect(ok).toHaveBeenCalledWith({ tours_seen: ['hunts.1', 'chat.1', 'logs.1'] });
    expect(window.localStorage.getItem(seenMirrorKey('ana'))).toBeNull();

    const fails = vi.fn(async () => false);
    await writeMarker({ ...base, loaded: true, patchMisc: fails, readSeen: async () => ['console.1'] });
    expect(readSeenMirror('ana')).toEqual(['console.1', 'chat.1', 'logs.1']);
  });
});
