/**
 * Round 19 SRC: a one-shot "run the test when this source's page opens" request, set by
 * the list's "Test now" and by the Add flow after a save, read once by the source page.
 * In memory only, so a refresh or a shared link never starts a test.
 */
let pending: { sourceId: string; switchTab: boolean } | null = null;

export function requestTestRun(sourceId: string, switchTab: boolean): void {
  pending = { sourceId, switchTab };
}

/** The request for this source, consumed; `null` when there is none. */
export function takeTestRun(sourceId: string): { switchTab: boolean } | null {
  if (!pending || pending.sourceId !== sourceId) return null;
  const { switchTab } = pending;
  pending = null;
  return { switchTab };
}
