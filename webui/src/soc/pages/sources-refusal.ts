/**
 * What the Sources list and the setup wizard's list say of a save the server refused because
 * the source changed, or was removed, after the list read it (`409 source_changed`; ruling I41).
 * Ruling I48: when the source is no longer stored the refusal carries `removed: true`, the save
 * creates nothing, and the sentence says someone removed it.
 *
 * Ruling I51: this module is loaded on the refusal path only (a dynamic import from the wizard,
 * an entry module, and from the Sources list), so none of it reaches the entry chunk. It reads
 * the error's body itself rather than through `sourceRefusal` (`@/lib/api-sources`), so loading
 * it fetches nothing else.
 */
import { toast } from 'sonner';

import { ApiError } from '@/lib/api';

/** How a list's save of a source was refused: the source changed, or it was removed. */
export type ListRefusal = 'changed' | 'removed';

/** The kind of a `409 source_changed` refusal; `null` for any other failure. */
export function listRefusal(error: unknown): ListRefusal | null {
  if (!(error instanceof ApiError)) return null;
  const detail = (error.body as { detail?: { code?: unknown; removed?: unknown } | null } | null | undefined)?.detail;
  if (detail?.code !== 'source_changed') return null;
  return detail.removed === true ? 'removed' : 'changed';
}

/**
 * What a list says of a save it refused that way, in the source page's words for its header
 * saves (VSRC3-1). `refused` begins it and names the source ("Prod ES was not turned off").
 */
export function listRefusalSentence(refused: string, kind: ListRefusal): string {
  return kind === 'removed'
    ? `${refused}. Someone removed this source after the list loaded, so nothing was saved. The list is reloading.`
    : `${refused}. Someone changed this source after the list loaded, so nothing was saved. The list is reloading; check it and try again.`;
}

/**
 * The setup wizard's Make primary that failed (NP-LIST-V1-3). A refusal shows the list's sentence
 * and answers `null`, so the wizard reads its list again; any other failure goes to `fail` (the
 * step's own error) and answers nothing.
 */
export function primaryFailed(error: unknown, name: string, fail: (error: unknown) => void): null | void {
  const kind = listRefusal(error);
  if (!kind) return fail(error);
  toast.error(listRefusalSentence(`${name} was not made the primary source`, kind));
  return null;
}
