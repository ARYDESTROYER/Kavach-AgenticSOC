/**
 * The finished-tour marker (Round 21 TOUR-D4). `misc.tours_seen` lists the tours a person
 * finished, `<tour>.<version>`; closing a tour early writes nothing. The server audits every
 * change of the list, so the marker is written only when the preferences were read
 * (`loaded`), merged with a fresh `GET /api/prefs/user` just before the write (the store
 * replaces a list whole, and another tab may have saved an entry since). Otherwise, or when
 * the read or the write fails, this browser keeps the list and merges it into the next
 * successful write.
 */
import { api } from '@/lib/api';
import { asSeenList, clearSeenMirror, readSeenMirror, writeSeenMirror } from './storage';

/** The newest finished tours kept (the backend's bound). */
export const MAX_TOURS_SEEN = 30;

const tourOf = (entry: string) => entry.slice(0, entry.lastIndexOf('.'));

/**
 * `list` with `entry` recorded: every item of the same tour (any version) dropped, each
 * remaining item at its last position, `entry` appended, the newest 30 kept.
 */
export function mergeSeen(list: readonly string[], entry: string): string[] {
  const tour = tourOf(entry);
  const out: string[] = [];
  for (const item of asSeenList(list)) {
    if (tourOf(item) === tour) continue;
    const at = out.indexOf(item);
    if (at >= 0) out.splice(at, 1);
    out.push(item);
  }
  out.push(entry);
  return out.slice(-MAX_TOURS_SEEN);
}

/** The account's finished tours, read fresh; null when the read failed. */
export async function readAccountSeen(): Promise<string[] | null> {
  try {
    const prefs = await api.prefs.getUser();
    return asSeenList((prefs?.misc as Record<string, unknown> | undefined)?.tours_seen);
  } catch {
    return null;
  }
}

export interface MarkerInput {
  id: string;
  version: number;
  username: string | null | undefined;
  /** The preferences were read this session (`usePrefs().loaded`). */
  loaded: boolean;
  /** `prefs.misc.tours_seen` as this session holds it. */
  sessionSeen: unknown;
  patchMisc: (patch: Record<string, unknown>) => Promise<boolean>;
  /** Injected in tests; defaults to {@link readAccountSeen}. */
  readSeen?: () => Promise<string[] | null>;
}

/** Record a finished tour; resolves `true` when the account saved it. */
export async function writeMarker(input: MarkerInput): Promise<boolean> {
  const entry = `${input.id}.${input.version}`;
  const keepLocally = () => {
    writeSeenMirror(input.username, mergeSeen(readSeenMirror(input.username), entry));
    return false;
  };
  if (!input.loaded) return keepLocally();
  const fresh = await (input.readSeen ?? readAccountSeen)();
  if (fresh === null) return keepLocally();
  const next = mergeSeen([...fresh, ...readSeenMirror(input.username), ...asSeenList(input.sessionSeen)], entry);
  const saved = await input.patchMisc({ tours_seen: next });
  if (saved) clearSeenMirror(input.username);
  else writeSeenMirror(input.username, next);
  return saved;
}
