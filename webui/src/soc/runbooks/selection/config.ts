/**
 * `Preferences.runbooks.selection` as the Settings editor shows it (Round 21, R21-RBS SPEC
 * 5.1): the stored values over the defaults, repaired the way the backend repairs them on load
 * (`config.RunbookSelectionConfig._repair`), so the editor shows what the server will store. A
 * method this release holds back (SIGNOFF S5) reads Rules, as the server reads it. With it, the
 * group caption the Settings section shows for the stored method (SPEC 9.1).
 *
 * Type-light and render-free: the Settings section imports it, so it imports nothing from the
 * selection kit (`method-words.ts` stays in lazy chunks, zero entry bytes).
 */
import type { Preferences } from '@/lib/types';
import type { RunbookSelectionMethod } from '@/lib/types-runbooks';

/** The four methods, as the server accepts them (the kit's `SELECTION_METHODS` in order). */
const SELECTION_MODES: readonly RunbookSelectionMethod[] = ['rules', 'scored', 'similar', 'ai_shortlist'];

/**
 * What a person may choose in this release when the server cannot say (SIGNOFF S5, W6 and
 * I104): Rules, Weighted score and AI picks from a shortlist, in that order, as
 * `config.RUNBOOK_SELECTION_AVAILABLE_MODES` holds them (`method-words.test.ts` reads the
 * backend's list). Similar description is held back.
 */
export const SELECTION_METHODS_AVAILABLE_FALLBACK: readonly RunbookSelectionMethod[] = ['rules', 'scored', 'ai_shortlist'];

/** The Runbooks on cases group caption by the stored method (SPEC 9.1). */
export const GROUP_CAPTION: Readonly<Record<RunbookSelectionMethod, string>> = Object.freeze({
  rules: 'Runbooks are chosen by their Applies when conditions, the same way every time. Each case says why its runbook was chosen.',
  scored: 'Runbooks are chosen by a weighted score, the same way every time. Each case says why its runbook was chosen.',
  similar:
    'Runbooks are chosen by how closely their description fits the detection, the same way every time. Each case says why its runbook was chosen.',
  ai_shortlist: 'Code shortlists runbooks and, on close calls, the AI picks one. Each case says why its runbook was chosen.',
});

/** `Preferences.runbooks.selection`, mirrored from backend `RunbookSelectionConfig`. */
export interface RunbookSelectionSettings {
  mode: RunbookSelectionMethod;
  min_score: number;
  similar_min_score: number;
  similar_margin: number;
  ai_close_calls_only: boolean;
  ai_shortlist_size: number;
  use_source_techniques: boolean;
}

/** Backend defaults. */
export const RUNBOOK_SELECTION_DEFAULTS: Readonly<RunbookSelectionSettings> = Object.freeze({
  mode: 'rules',
  min_score: 0.4,
  similar_min_score: 2.5,
  similar_margin: 0.4,
  ai_close_calls_only: true,
  ai_shortlist_size: 3,
  use_source_techniques: true,
});

/** `RUNBOOK_SELECTION_BOUNDS` (backend): `[low, high, integer]` per numeric field. */
export const RUNBOOK_SELECTION_BOUNDS: Readonly<Record<
  'min_score' | 'similar_min_score' | 'similar_margin' | 'ai_shortlist_size',
  readonly [number, number, boolean]
>> = Object.freeze({
  min_score: [0.2, 0.9, false],
  similar_min_score: [1, 10, false],
  similar_margin: [0.05, 0.7, false],
  ai_shortlist_size: [2, 5, true],
});

const SWITCHES = ['ai_close_calls_only', 'use_source_techniques'] as const;

/** The stored block, as a plain record (empty when absent or not an object). */
export function storedSelectionBlock(prefs: Pick<Preferences, 'runbooks'> | Preferences): Record<string, unknown> {
  const raw = (prefs as { runbooks?: { selection?: unknown } }).runbooks?.selection;
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

/**
 * The block as the editor shows it. `available` is the methods a person may choose in this
 * release (the server's `available_methods`, else the fallback): a stored method outside it
 * reads Rules, as the server's load repair reads it.
 */
export function runbookSelectionConfig(
  prefs: Pick<Preferences, 'runbooks'> | Preferences,
  available: readonly RunbookSelectionMethod[] = SELECTION_METHODS_AVAILABLE_FALLBACK,
): RunbookSelectionSettings {
  const stored = storedSelectionBlock(prefs);
  const out: RunbookSelectionSettings = { ...RUNBOOK_SELECTION_DEFAULTS };
  const mode = stored.mode;
  if (typeof mode === 'string' && (SELECTION_MODES as readonly string[]).includes(mode)) {
    out.mode = available.includes(mode as RunbookSelectionMethod) ? (mode as RunbookSelectionMethod) : 'rules';
  }
  for (const key of SWITCHES) {
    if (typeof stored[key] === 'boolean') out[key] = stored[key] as boolean;
  }
  for (const [key, [lo, hi, integer]] of Object.entries(RUNBOOK_SELECTION_BOUNDS)) {
    const value = stored[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const clamped = Math.min(hi, Math.max(lo, value));
    (out as unknown as Record<string, number>)[key] = integer ? Math.trunc(clamped) : clamped;
  }
  return out;
}

/** Which conditional fields a method shows (SPEC 8.1). */
export function fieldsFor(mode: RunbookSelectionMethod): {
  minScore: boolean;
  similar: boolean;
  ai: boolean;
  sourceTechniques: boolean;
} {
  return {
    minScore: mode === 'scored' || mode === 'ai_shortlist',
    similar: mode === 'similar' || mode === 'ai_shortlist',
    ai: mode === 'ai_shortlist',
    sourceTechniques: mode !== 'rules',
  };
}
