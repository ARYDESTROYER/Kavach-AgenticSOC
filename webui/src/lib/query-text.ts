/**
 * Round 19 (EVT SPEC 4.2a): condition text, the ONE way a value becomes Logs query text.
 *
 * Filter for, Filter out, autocomplete, "Search this IP in any role", the entity band,
 * every "Open in Logs" and the legacy link rewrite all call these two functions, never a
 * string template of their own (#9: a clicked value is source data and must never change
 * the query's meaning). The output is `field:"value"` (or `NOT field:"value"`), and a list
 * `field:("a" OR "b")`: the value is always a phrase, with `\` written `\\` and then `"`
 * written `\"`; nothing else changes. A value that cannot be searched for (empty, over
 * 1,024 characters, holding a control, format or unassigned character or a line or
 * paragraph separator) or a field that is not a field name gives `null`, and the Console
 * shows the action disabled with "This value cannot be searched for. Copy it instead."
 *
 * The Python twin is `backend/app/connectors/filter_grammar.condition_text`; both read the
 * golden table `query-text.contract.json`, so they cannot drift. Lazy only.
 */

/** The tooltip of an action whose value the serialiser refuses. */
export const REFUSED_VALUE_TEXT = 'This value cannot be searched for. Copy it instead.';

/** The longest value a condition takes (`filter_grammar.CONDITION_VALUE_MAX`). */
export const CONDITION_VALUE_MAX = 1_024;
/** The most values a list takes (`filter_grammar.MAX_LIST`). */
export const CONDITION_LIST_MAX = 100;

export type ConditionMode = 'for' | 'out';

/** The product's own search keywords (`filter_grammar.VIRTUAL_HINTS`). */
export const VIRTUAL_FIELDS: ReadonlySet<string> = new Set([
  '@source',
  '@role',
  '@feed',
  '@level',
  '@rule',
  '@ip',
  '@ip.source',
  '@ip.destination',
  '@user',
  '@user.source',
  '@user.destination',
  '@host',
  '@domain',
  '@domain.source',
  '@domain.destination',
  '@hash',
  '@url',
]);

/** A field path an operator may name (`entity_fields.valid_field_path`). */
const FIELD_PATH_RE = /^[A-Za-z0-9_@][A-Za-z0-9_@.-]{0,199}$/;
/** Unicode category C (control, format, surrogate, private use, unassigned) or U+2028/9. */
const REFUSED_CHAR_RE = /[\p{C}\u2028\u2029]/u;

/** Whether `name` is a field a condition can name (a keyword or a field path). */
export function isConditionField(name: unknown): name is string {
  return typeof name === 'string' && (VIRTUAL_FIELDS.has(name) || (FIELD_PATH_RE.test(name) && !name.includes('..')));
}

/** Whether `value` can be searched for (counted in code points, like the server). */
export function isConditionValue(value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false;
  if (value.length > CONDITION_VALUE_MAX && [...value].length > CONDITION_VALUE_MAX) return false;
  return !REFUSED_CHAR_RE.test(value);
}

function phrase(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** `field:"value"` or `NOT field:"value"`; null when refused. */
export function conditionText(field: unknown, value: unknown, mode: ConditionMode = 'for'): string | null {
  if (!isConditionField(field) || !isConditionValue(value)) return null;
  const text = `${field}:${phrase(value)}`;
  return mode === 'out' ? `NOT ${text}` : text;
}

/** `field:("a" OR "b")` for 1 to 100 values; null when any value is refused. */
export function valuesText(field: unknown, values: readonly unknown[], mode: ConditionMode = 'for'): string | null {
  if (!isConditionField(field) || !Array.isArray(values)) return null;
  if (values.length < 1 || values.length > CONDITION_LIST_MAX) return null;
  if (!values.every(isConditionValue)) return null;
  const text = `${field}:(${(values as string[]).map(phrase).join(' OR ')})`;
  return mode === 'out' ? `NOT ${text}` : text;
}

/** A value as a free-text phrase (`"failed password"`), the same quoting; null when refused. */
export function phraseText(value: unknown): string | null {
  return isConditionValue(value) ? phrase(value) : null;
}

/** One value or a list as condition text: a single value reads as `field:"v"`. */
export function filterText(field: unknown, values: readonly unknown[], mode: ConditionMode = 'for'): string | null {
  return values.length === 1 ? conditionText(field, values[0], mode) : valuesText(field, values, mode);
}

/** Join condition texts with AND, leaving out the refused ones (null when none is left). */
export function andText(parts: ReadonlyArray<string | null | undefined>): string | null {
  const kept = parts.filter((part): part is string => typeof part === 'string' && part !== '');
  return kept.length ? kept.join(' AND ') : null;
}
