/**
 * Round 21 ruling I18: the Console decides that a source holds severity values by the rule the
 * server reads them with. The golden table `severity-values.contract.json` is read here against
 * `severityValueMap` and by `backend/tests/test_severity_value_map_contract.py` against
 * `clean_severity_value_map`, so the two rules cannot drift.
 *
 * Ruling I32: the table lists each cleaned map in the order the server keeps it, which the backend
 * test pins. A parsed JSON object lists keys that read as integers first, so the Console cannot know
 * that order for such keys: this test compares the entries without the place of a numeral key, and
 * every other key in the table's order, which JavaScript keeps. Whether a map is usable, held or
 * saved with both never depends on that order.
 */
import { describe, expect, it } from 'vitest';

import contract from '../severity-values.contract.json';
import { severityValueMap } from '../OtherSections';

interface ContractCase {
  name: string;
  key?: string;
  value?: unknown;
  map?: unknown;
  usable: boolean;
  cleaned: Record<string, number> | null;
}

const CASES = (contract as { cases: ContractCase[] }).cases;

function raw(c: ContractCase): unknown {
  return 'map' in c ? c.map : { [c.key as string]: c.value };
}

/** A key a JavaScript object lists before every other key, whatever its place: an array index. */
function indexKey(key: string): boolean {
  return /^(0|[1-9]\d*)$/.test(key) && Number(key) < 2 ** 32 - 1;
}

/** Entries in key order, so a numeral key's place does not count. */
function byKey(entries: [string, number][]): [string, number][] {
  return [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

describe('severityValueMap: the golden table (I18)', () => {
  it('has the cases the ruling names', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length);
    expect(CASES.some((c) => c.key === 'bad key!' && !c.usable)).toBe(true);
    expect(CASES.some((c) => c.value === true && !c.usable)).toBe(true);
    expect(CASES.some((c) => c.value === '50' && !c.usable)).toBe(true);
  });

  it('reads an integer too large for a float as Infinity, so it is unusable (I33)', () => {
    const huge = CASES.find((c) => c.name === 'an integer too large for a float');
    expect(huge?.value).toBe(Infinity);
    expect(huge?.usable).toBe(false);
  });

  it('cannot know the place of a numeral key: JavaScript lists it first (I32)', () => {
    const mixed = CASES.find((c) => c.name === 'a numeral key after a word key');
    // The table's text puts "high" first, as the server keeps it; the parsed object does not.
    expect(Object.keys(mixed?.cleaned ?? {})).toEqual(['1', 'high']);
    expect(severityValueMap({ severity_value_map: mixed?.map }).map(([k]) => k)).toEqual(['1', 'high']);
  });

  it.each(CASES.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const entries = severityValueMap({ severity_value_map: raw(c) });
    const expected = c.cleaned ? Object.entries(c.cleaned) : [];
    expect(entries.length > 0).toBe(c.usable);
    // The same entries, without the place of a numeral key (I32) ...
    expect(byKey(entries)).toEqual(byKey(expected));
    // ... and every other key in the server's order.
    const others = (list: [string, number][]) => list.map(([k]) => k).filter((k) => !indexKey(k));
    expect(others(entries)).toEqual(others(expected));
  });
});
