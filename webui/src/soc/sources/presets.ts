/**
 * Round 21 (SRC SPEC 6.1, 6.2, SRC-D1, SRC-D13, SRC-D19): vendor presets in the Console.
 *
 * A preset is server data on its base connector's manifest (`ConnectorManifest.presets`). The
 * Console applies it to a new source's draft when a person chooses it, so every seeded value
 * is visible and editable before the save; the source remembers only `config.preset_id`.
 * Pure: no request, no React. Preset text is trusted copy authored in code, rendered as text
 * nodes with code spans only (#9).
 */
import type {
  ConnectorManifest,
  ConnectorPreset,
  PresetCapability,
  PresetCategory,
  SourceInstance,
} from '@/lib/types';
import { SOURCE_MARK_CATALOG, type SourceMarkDefinition } from '@/design-system/assets/source-marks';

import { draftFrom, manifestIsPull, MAPPING_KEYS, type MappingKey, type SourceDraft } from './draft';

/* ------------------------------------------------------------------ words --- */

/** The product groups of the catalogue, in order (SPEC 5.3); an empty group is not shown. */
export const PRESET_GROUPS: readonly { id: string; label: string; categories: readonly PresetCategory[] }[] = [
  { id: 'firewalls', label: 'Firewalls', categories: ['firewall'] },
  { id: 'endpoint', label: 'Endpoint', categories: ['endpoint'] },
  { id: 'identity', label: 'Identity and sign-in', categories: ['identity'] },
  { id: 'cloud', label: 'Cloud', categories: ['cloud_audit', 'threat_finding'] },
  { id: 'network', label: 'Network monitoring', categories: ['ids', 'network_monitor'] },
  { id: 'systems', label: 'Operating systems', categories: ['host_events'] },
  { id: 'formats', label: 'Standard formats', categories: ['structured_log'] },
  { id: 'pipelines', label: 'Log pipelines', categories: ['log_pipeline'] },
];

/** The heading a preset's category is listed under. */
export function presetGroupLabel(category: PresetCategory): string {
  return PRESET_GROUPS.find((g) => g.categories.includes(category))?.label ?? 'Other products';
}

export const CAPABILITY_WORD: Record<PresetCapability, string> = {
  fields_mapped: 'Fields mapped',
  partly_mapped: 'Partly mapped',
  message_only: 'Message only',
};

/** What a preset's capability word means for this preset (section 10). */
export function capabilityExplanation(preset: Pick<ConnectorPreset, 'capability' | 'unmapped_note'>): string {
  if (preset.capability === 'fields_mapped') return 'Address, user, host, rule, severity and time come from each record.';
  if (preset.capability === 'message_only') {
    return 'Stored and searchable as text. Addresses, users and rules are not extracted yet.';
  }
  return preset.unmapped_note;
}

export const TRADEMARK_NOTICE =
  'Product names are trademarks of their owners. Agentic SOC uses them only to say which products it works with, and this implies no endorsement.';

export const NOT_BUILT_SENTENCE =
  'Agentic SOC does not read these directly yet. Several of them can send through a preset above.';

/* ------------------------------------------------------------------ lookup --- */

export interface PresetEntry {
  preset: ConnectorPreset;
  manifest: ConnectorManifest;
}

/**
 * Every preset the loaded manifests carry, each with its base connector, in the server's
 * order. A preset is listed only when its base connector's manifest is present (an older or
 * a trimmed server lists none).
 */
export function presetEntries(connectors: readonly ConnectorManifest[]): PresetEntry[] {
  const out: PresetEntry[] = [];
  for (const manifest of connectors) {
    for (const preset of manifest.presets ?? []) {
      if (preset && preset.base_type === manifest.source_type) out.push({ preset, manifest });
    }
  }
  return out;
}

/** Whether a server lists presets at all (it then also takes the parse preview's ceiling, SRC-D21). */
export function serverHasPresets(connectors: readonly ConnectorManifest[]): boolean {
  return connectors.some((c) => Array.isArray(c.presets));
}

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

/** A saved source's stored `preset_id`, whatever this version knows of it. */
export function storedPresetId(source: Pick<SourceInstance, 'config'>): string | null {
  const id = source.config?.preset_id;
  return typeof id === 'string' && id ? id : null;
}

/**
 * The reserved connector types this backend does not read (SRC-D19): the source types the
 * Console knows a mark for, less `generic`, that have no manifest, in the catalogue's order.
 */
export function notBuiltYet(connectors: readonly ConnectorManifest[]): SourceMarkDefinition[] {
  const known = new Set(connectors.map((c) => c.source_type));
  return SOURCE_MARK_CATALOG.filter((m) => m.sourceType !== 'generic' && !known.has(m.sourceType));
}

/** A reserved type's name as text ("Microsoft Sentinel"), from its mark's label. */
export function reservedName(mark: Pick<SourceMarkDefinition, 'label'>): string {
  return mark.label.replace(/ source$/, '');
}

/* ------------------------------------------------------------------ apply --- */

/**
 * A new draft with a preset's seeds (SPEC 6.2): its config and `preset_id`, its role for a
 * push connector (ingest reads `config.role`), its field mapping into the mapping fields, its
 * ladder maximum, its pattern for a pull connector and its name. Manifest defaults are never
 * written, so the saved body holds only what the person or the preset set. The caller sets
 * the id (`newSourceId(preset.name)`).
 */
export function applyPreset(draft: SourceDraft, preset: ConnectorPreset, manifest: ConnectorManifest): SourceDraft {
  const pull = manifestIsPull(manifest);
  const config: Record<string, unknown> = { ...draft.config, ...cloneConfig(preset.config), preset_id: preset.id };
  if (!pull) config.role = preset.role;
  const mappings = { ...draft.mappings };
  for (const key of MAPPING_KEYS) {
    const value = preset.field_mapping?.[key as MappingKey];
    if (typeof value === 'string' && value.trim()) mappings[key] = value.trim();
  }
  return {
    ...draft,
    config,
    mappings,
    severityScaleMax: preset.severity_scale_max != null ? String(preset.severity_scale_max) : draft.severityScaleMax,
    pattern: pull && preset.data_view_pattern ? preset.data_view_pattern : draft.pattern,
    displayName: preset.name,
  };
}

function cloneConfig(config: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config ?? {})) {
    if (k === 'preset_id' || k === 'role') continue;
    out[k] = v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
  }
  return out;
}

/**
 * "Use the plain connector instead": the bare connector's draft, without `preset_id`, keeping
 * the id, what the person typed as secrets, the primary and turned-on choices, and the name
 * when the person changed it from the preset's.
 */
export function plainDraft(draft: SourceDraft, preset: ConnectorPreset, manifest: ConnectorManifest): SourceDraft {
  const fresh = draftFrom(manifest, null);
  return {
    ...fresh,
    id: draft.id,
    secrets: draft.secrets,
    enabled: draft.enabled,
    isPrimary: draft.isPrimary,
    useDeployment: draft.useDeployment,
    displayName: draft.displayName.trim() === preset.name ? manifest.display_name : draft.displayName,
  };
}

/* ------------------------------------------------------------- review rows --- */

/**
 * What the Review step says about the evidence list a preset adds (SRC-D16): the server
 * writes the preset's paths before a copy of the global list, at most 64, unless the global
 * list is the wildcard.
 */
export function evidenceFieldsSentence(extra: readonly string[], globalFields: readonly string[] | null): string | null {
  if (!extra.length) return null;
  if (globalFields && globalFields.length === 1 && globalFields[0] === '*') {
    return 'Your global list already includes every field, so nothing is added.';
  }
  const n = extra.length;
  const base = `A copy of your global list as it is now, with ${n} ${n === 1 ? 'field' : 'fields'} from the preset first. Later changes to the global list do not reach this source.`;
  if (!globalFields) return base;
  const global = globalFields.filter((f) => !extra.includes(f));
  const left = Math.max(0, n + global.length - 64);
  return left > 0 ? `${base} ${left} of your global fields ${left === 1 ? 'is' : 'are'} left out, because a source holds at most 64.` : base;
}
