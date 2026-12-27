/**
 * The Weighted score explanation prints the numbers `explain.contract.json`'s `selection` entry
 * pins for the server (Round 21, R21-RBS SPEC 12.5): each weight rounded to 4 decimals half up,
 * the score the rounded sum of the rounded weights. `backend/tests/test_explain_contract.py`
 * reads the same vectors with `runbook_select.round4`.
 */
import { describe, expect, it } from 'vitest';

import contract from '../explain.contract.json';
import { explainSelectionScore, round4, selectionScore, weightText } from '../selection';
import type { RunbookSelectionRecord } from '@/lib/types-runbooks';

const entry = (contract as unknown as {
  selection: { decimals: number; vectors: { name: string; raw: number[]; weights: number[]; score: number }[] };
}).selection;

describe('selection explain contract', () => {
  it('rounds every vector as the server does', () => {
    expect(entry.decimals).toBe(4);
    expect(entry.vectors.length).toBeGreaterThanOrEqual(5);
    for (const v of entry.vectors) {
      expect(v.raw.map(round4), v.name).toEqual(v.weights);
      expect(selectionScore(v.raw), v.name).toBe(v.score);
    }
  });

  it('shows a weight with at most 4 decimals and at least 2', () => {
    expect(weightText(0.4)).toBe('0.40');
    expect(weightText(0.505)).toBe('0.505');
    expect(weightText(0.00005)).toBe('0.0001');
    expect(weightText(1.441)).toBe('1.441');
  });

  it('explains a recorded score: inputs, the sum, the bar, recorded provenance', () => {
    const record = {
      method: 'scored',
      posture: 'guides_agent',
      basis: 'after_verdict',
      weights_version: 1,
      score: 0.505,
      bar: 0.4,
      exact_matches: 0,
      factors: [
        { name: 'technique', weight: 0.4, value: 'T1110', origin: 'source' },
        { name: 'entity_type', weight: 0.08, value: 'user', origin: null },
        { name: 'priority', weight: 0.025, value: '50', origin: null },
      ],
    } as unknown as RunbookSelectionRecord;
    const explanation = explainSelectionScore(record, { labelOf: (f) => `${f.name} ${f.value ?? ''}`.trim() });
    expect(explanation).not.toBeNull();
    expect(explanation!.value).toBe(0.505);
    expect(explanation!.display).toBe('0.505');
    expect(explanation!.provenance).toBe('recorded');
    expect(explanation!.inputs.map((i) => i.value)).toEqual(['0.40', '0.08', '0.025']);
    expect(explanation!.steps[0]).toMatchObject({ label: 'Sum of the weights', expression: '0.40 + 0.08 + 0.025', result: '0.505' });
    expect(explanation!.steps[1]).toMatchObject({ label: 'Against the bar', result: 'Clears the bar' });
    expect(explanation!.caveats).toContain('Weights version 1.');
    expect(JSON.stringify(explanation)).not.toMatch(/[\u2013\u2014]/);
  });

  it('has nothing to explain without factors or a score', () => {
    expect(explainSelectionScore(null, { labelOf: () => '' })).toBeNull();
    expect(
      explainSelectionScore({ method: 'rules', factors: [], score: null } as unknown as RunbookSelectionRecord, { labelOf: () => '' }),
    ).toBeNull();
  });
});
