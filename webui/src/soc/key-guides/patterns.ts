/**
 * Round 21 (KGD-D15, SPEC 5.9.4): write the index patterns a source or the deployment reads
 * into the Elasticsearch key guide's code, in place of its placeholder. Only safe values are
 * written: an exclusion (`-logs-debug*`) means nothing in role descriptors, a cross-cluster
 * pattern (`remote:logs-*`) needs `remote_indices`, which the one request does not grant, and
 * a key on every index (`*`) is never written in; the placeholder shows instead.
 */

const SAFE_PATTERN = /^[^"\\\s,]+$/;
const MAX_PATTERNS = 20;
const MAX_LENGTH = 255;

/** The patterns that may be written, trimmed, filtered and de-duplicated in order. */
export function cleanPatterns(patterns: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of patterns) {
    const value = raw.trim();
    if (!value || value.startsWith('-') || value.includes(':')) continue;
    if (!out.includes(value)) out.push(value);
  }
  return out;
}

/**
 * `body` with every `["<placeholder>"]` replaced by the patterns as a JSON list, and
 * whether that happened. Nothing changes unless 1 to 20 safe patterns remain, none is `*`,
 * and the body holds the placeholder token.
 */
export function applyPatterns(
  body: string,
  placeholder: string | null | undefined,
  patterns: readonly string[] | null | undefined,
): { body: string; applied: boolean } {
  if (!placeholder || !patterns) return { body, applied: false };
  const entries = cleanPatterns(patterns);
  if (entries.length < 1 || entries.length > MAX_PATTERNS) return { body, applied: false };
  if (entries.some((p) => p === '*' || p.length > MAX_LENGTH || !SAFE_PATTERN.test(p))) {
    return { body, applied: false };
  }
  const token = `["${placeholder}"]`;
  if (!body.includes(token)) return { body, applied: false };
  // Spaced like the rest of the role descriptor (`["read", "view_index_metadata"]`, review KX-14).
  const list = `[${entries.map((entry) => JSON.stringify(entry)).join(', ')}]`;
  return { body: body.split(token).join(list), applied: true };
}
