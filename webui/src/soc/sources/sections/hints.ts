/**
 * Round 19 SRC (sources SPEC 5.4 step 5, 5.5): what a test in this page session saw about
 * each field, for the mapping pickers: its type family, how often it is set and the first
 * sample's value. Names and values are untrusted text (#9) shown as plain text only; they
 * are never stored (the stored report holds no field names beyond its sentences).
 */
import type { SourceTestCheck } from '@/lib/types-sources';

export interface FieldHint {
  path: string;
  family: string | null;
  /** Percent of events in the window with a value (C12, C13). */
  populated: number | null;
  /** The first sample's value (C18), cut for display. */
  sample: string | null;
}

export type FieldHints = Record<string, FieldHint>;

type Ev = Record<string, unknown>;
const arr = (v: unknown): Ev[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Ev[]) : []);

function put(hints: FieldHints, path: unknown, patch: Partial<FieldHint>) {
  if (typeof path !== 'string' || !path) return;
  const prev = hints[path] ?? { path, family: null, populated: null, sample: null };
  hints[path] = {
    ...prev,
    family: prev.family ?? patch.family ?? null,
    populated: prev.populated ?? patch.populated ?? null,
    sample: prev.sample ?? patch.sample ?? null,
  };
}

/** Fold the checks of a run into one hint per field path. */
export function fieldHintsFrom(checks: Record<string, SourceTestCheck>): FieldHints {
  const hints: FieldHints = {};
  const c13 = checks.C13?.evidence;
  for (const feed of arr(c13?.feeds)) {
    for (const f of arr(feed.fields)) {
      if (!f.exists) continue;
      const top = arr(f.top)[0];
      put(hints, f.path, {
        family: typeof f.family === 'string' ? f.family : null,
        populated: typeof f.populated_pct === 'number' ? f.populated_pct : null,
        sample: top && top.value != null ? String(top.value).slice(0, 80) : null,
      });
    }
  }
  const kinds = (checks.C12?.evidence?.kinds ?? {}) as Record<string, unknown>;
  for (const fields of Object.values(kinds)) {
    for (const f of arr(fields)) {
      if (!f.searchable) continue;
      put(hints, f.path, {
        family: typeof f.family === 'string' ? f.family : null,
        populated: typeof f.populated_pct === 'number' ? f.populated_pct : null,
      });
    }
  }
  for (const d of arr(checks.C7?.evidence?.date_fields)) put(hints, d.path, { family: 'date' });
  const sample = arr(checks.C18?.evidence?.samples)[0];
  for (const f of arr(sample?.fields)) {
    const value = f.value == null ? null : typeof f.value === 'string' ? f.value : JSON.stringify(f.value);
    put(hints, f.path, { family: typeof f.family === 'string' ? f.family : null, sample: value ? value.slice(0, 80) : null });
  }
  return hints;
}

/** The candidate fields of a mapping, those of a suitable family first. */
export function candidatesFor(hints: FieldHints, families: string[]): FieldHint[] {
  const all = Object.values(hints);
  const fits = all.filter((h) => h.family && families.includes(h.family));
  const rest = all.filter((h) => !h.family || !families.includes(h.family));
  const byUse = (a: FieldHint, b: FieldHint) => (b.populated ?? -1) - (a.populated ?? -1) || a.path.localeCompare(b.path);
  return [...fits.sort(byUse), ...rest.sort(byUse)].slice(0, 60);
}
