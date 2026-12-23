/**
 * Round 21 (SRC-D2): which preset a saved source was started from. Its own module so the
 * Sources list (on the route's first chunk) reads it without pulling in the rest of the preset
 * helpers (`presets.ts`), which only the lazy Add, Browse and source page chunks need. Pure.
 */
import type { ConnectorManifest, ConnectorPreset, SourceInstance } from '@/lib/types';

/** A known preset of the given type by id; a preset of another base type is ignored (SRC-D2). */
export function presetById(
  connectors: readonly ConnectorManifest[],
  sourceType: string,
  presetId: unknown,
): ConnectorPreset | null {
  if (typeof presetId !== 'string' || !presetId) return null;
  const manifest = connectors.find((c) => c.source_type === sourceType);
  return manifest?.presets?.find((p) => p.id === presetId && p.base_type === sourceType) ?? null;
}

/** The preset a saved source was started from, when this version knows it. */
export function presetOfSource(source: SourceInstance, connectors: readonly ConnectorManifest[]): ConnectorPreset | null {
  return presetById(connectors, source.source_type, source.config?.preset_id);
}
