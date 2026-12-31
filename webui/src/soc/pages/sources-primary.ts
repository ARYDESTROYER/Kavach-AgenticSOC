/**
 * Source row rules shared by the Sources page and the setup wizard, so neither offers
 * more than the server honours.
 *
 * - B43: a Demo Mode overlay row is read-only. It shows `DEMO_MANAGED_REASON` and no
 *   actions, and the server answers `409 source_demo_readonly` for a write to its id.
 * - B46: the server keeps `is_primary` only for a pull source that is not a receiver
 *   (`upsert_source` in `backend/app/api/routes.py`) and answers 200 either way, so Make
 *   primary is offered only for a pull source and its success is read from the returned
 *   list, never assumed. I80: and only where the connector's manifest, when it lists ingest
 *   modes, lists pull, which a receiver's never does.
 * - I41: a list's save of a source sends the revision the list read, and a source someone
 *   else changed since is refused (`409 source_changed`); both lists say so in one sentence,
 *   which `./sources-refusal` holds and loads on that path only (ruling I51).
 *
 * The wizard is an entry module, so this file stays small.
 */
import type { ConnectorManifest, SourceInstance } from '@/lib/types';

/** What a Demo Mode overlay row shows in place of its actions. */
export const DEMO_MANAGED_REASON = 'Managed by Demo Mode';

/** The warning when a Make primary write did not make the source primary. */
export const PRIMARY_PULL_ONLY = 'Only a pull source can be the primary source.';

/**
 * True when Make primary may be offered for this source: its own ingest mode is pull and,
 * when its connector's manifest lists ingest modes, they include pull (ruling I80). The
 * server always stores `ingest_mode`; only a row without one falls back to the server's
 * default, the connector's first ingest mode. A receiver's manifest never lists pull
 * (`backend/tests/test_round21_primary_manifest_rule.py` holds it for every registered
 * connector), so a receiver a client outside the Console stored with ingest mode pull is
 * not offered it. A manifest that lists no ingest modes (a connector that declares none)
 * says nothing either way, so the row's own mode decides, as before. A Demo overlay row never
 * qualifies.
 */
export function canBePrimary(source: SourceInstance, { ingest_modes: modes = [] }: Partial<ConnectorManifest> = {}): boolean {
  const mode = source.ingest_mode || modes[0];
  return !source.demo && mode === 'pull' && (!modes.length || modes.includes(mode));
}

/** True when the upsert's returned list holds this source as the primary source. */
export function primaryConfirmed(
  response: { sources?: SourceInstance[] } | null | undefined,
  sourceId: string,
): boolean {
  return Boolean(response?.sources?.some((s) => s.id === sourceId && s.is_primary === true));
}
