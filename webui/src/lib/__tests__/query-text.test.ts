/**
 * Round 19 (EVT SPEC 4.2a): the Console's value-to-text serialiser against the golden table
 * `query-text.contract.json`, which `backend/tests/test_filter_grammar_text.py` reads too,
 * so the two sides cannot drift.
 */
import { describe, expect, it } from 'vitest';

import contract from '../query-text.contract.json';
import {
  REFUSED_VALUE_TEXT,
  andText,
  conditionText,
  filterText,
  isConditionField,
  isConditionValue,
  valuesText,
} from '../query-text';

interface ContractCase {
  field: string;
  value?: string;
  values?: string[];
  mode: 'for' | 'out';
  text: string | null;
}

const CASES = (contract as { cases: ContractCase[] }).cases;

describe('query text: the golden table', () => {
  it('has the cases the spec names', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(18);
    expect(CASES.some((c) => c.values)).toBe(true);
    expect(CASES.some((c) => c.text === null)).toBe(true);
  });

  it.each(CASES.map((c, i) => [i, c] as const))('case %i', (_i, c) => {
    const got = c.values ? valuesText(c.field, c.values, c.mode) : conditionText(c.field, c.value, c.mode);
    expect(got).toBe(c.text);
  });
});

describe('query text: refusals and helpers', () => {
  it('refuses fields that are not field names and values it cannot search for', () => {
    expect(isConditionField('@ip')).toBe(true);
    expect(isConditionField('@timestamp')).toBe(true);
    expect(isConditionField('-x')).toBe(false);
    expect(isConditionField('a..b')).toBe(false);
    expect(isConditionField('bad field')).toBe(false);
    expect(isConditionValue('')).toBe(false);
    expect(isConditionValue('a\u0000b')).toBe(false);
    expect(isConditionValue('a‏b')).toBe(false);
    expect(isConditionValue('🙂'.repeat(1024))).toBe(true);
    expect(isConditionValue('🙂'.repeat(1025))).toBe(false);
    expect(conditionText('user.name', 42)).toBeNull();
    expect(valuesText('user.name', [])).toBeNull();
    expect(valuesText('user.name', Array.from({ length: 101 }, (_, i) => `u${i}`))).toBeNull();
    expect(REFUSED_VALUE_TEXT).toBe('This value cannot be searched for. Copy it instead.');
  });

  it('writes one value as a condition and several as a list', () => {
    expect(filterText('@source', ['demo-elastic'])).toBe('@source:"demo-elastic"');
    expect(filterText('@source', ['a', 'b'])).toBe('@source:("a" OR "b")');
    expect(andText(['@source:"a"', null, '@rule:"r"'])).toBe('@source:"a" AND @rule:"r"');
    expect(andText([null, undefined])).toBeNull();
  });
});
