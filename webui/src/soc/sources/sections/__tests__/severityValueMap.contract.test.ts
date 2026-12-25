/**
 * Round 21 ruling I18: the Console decides that a source holds severity values by the rule the
 * server reads them with. The golden table `severity-values.contract.json` is read here against
 * `severityValueMap` and by `backend/tests/test_severity_value_map_contract.py` against
 * `clean_severity_value_map`, so the two rules cannot drift.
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

  it.each(CASES.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const entries = severityValueMap({ severity_value_map: raw(c) });
    expect(entries.length > 0).toBe(c.usable);
    expect(entries).toEqual(c.cleaned ? Object.entries(c.cleaned) : []);
  });
});
