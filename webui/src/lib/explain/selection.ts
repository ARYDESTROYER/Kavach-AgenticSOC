/**
 * The Weighted score explanation (Round 21, R21-RBS SPEC 8.4): the factors a selection
 * recorded, their sum and the bar it was compared with. `explain.contract.json`'s `selection`
 * entry pins the rounding on both ends (`backend/tests/test_explain_contract.py` reads the same
 * vectors): each factor's weight is rounded to 4 decimals half up and the score is the rounded
 * sum of the rounded weights.
 *
 * The record was written when the runbook was chosen, so the provenance is `recorded`. Factor
 * values (rule names, technique ids) are case data and stay plain text (#9). Its own module: the
 * entry chunk never carries it.
 */
import type { RunbookSelectionFactor, RunbookSelectionRecord } from '@/lib/types-runbooks';

import type { Explanation, ExplanationInput, ExplanationStep } from './types';

/** Round half up to 4 decimals, the server's `runbook_select.round4`: floor(x * 10000 + 0.5) / 10000. */
export function round4(value: number): number {
  return Math.floor(value * 10_000 + 0.5) / 10_000;
}

/** The score of a list of weights: round4 of the sum of the rounded weights. */
export function selectionScore(weights: readonly number[]): number {
  return round4(weights.reduce((sum, w) => sum + round4(w), 0));
}

/** A weight or a score as it is shown: up to 4 decimals, at least 2. */
export function weightText(value: number): string {
  const text = round4(value).toFixed(4);
  return text.replace(/(\.\d{2}\d*?)0+$/, '$1');
}

export interface SelectionExplainOptions {
  /** The words of each factor (the selection kit's `factorLabel`). */
  labelOf: (factor: RunbookSelectionFactor) => string;
}

/**
 * The explanation of a Weighted score pick, or null when the record holds no factors (a Rules
 * record, an exact match recorded without a score, or an older run).
 */
export function explainSelectionScore(
  record: RunbookSelectionRecord | null | undefined,
  { labelOf }: SelectionExplainOptions,
): Explanation | null {
  const factors = record?.factors ?? [];
  if (!record || !factors.length || typeof record.score !== 'number') return null;
  const weights = factors.map((f) => round4(Number(f.weight) || 0));
  const score = selectionScore(weights);
  const bar = typeof record.bar === 'number' ? record.bar : null;
  const inputs: ExplanationInput[] = factors.map((factor, i) => ({
    key: `${factor.name}-${i}`,
    label: labelOf(factor),
    value: weightText(weights[i] ?? 0),
    source: 'Recorded when the runbook was chosen',
  }));
  const steps: ExplanationStep[] = [
    { label: 'Sum of the weights', expression: weights.map(weightText).join(' + '), result: weightText(score) },
  ];
  if (bar !== null) {
    steps.push({
      label: 'Against the bar',
      expression: `${weightText(score)} ${score >= bar ? '>=' : '<'} ${weightText(bar)}`,
      result: score >= bar ? 'Clears the bar' : 'Under the bar',
    });
  }
  const caveats: string[] = [];
  if (typeof record.weights_version === 'number') caveats.push(`Weights version ${record.weights_version.toLocaleString()}.`);
  if (record.exact_matches > 0) {
    caveats.push('Its Applies when conditions match this case, so it was chosen among the runbooks that match.');
  }
  return {
    metric: 'selection_score',
    title: 'Weighted score',
    value: score,
    display: weightText(score),
    summary: `Score ${weightText(score)}: ${factors.map((f, i) => `${labelOf(f)} ${weightText(weights[i] ?? 0)}`).join(', ')}${
      bar !== null ? `, against a bar of ${weightText(bar)}` : ''
    }.`,
    formula: 'round4(sum of round4(weight of each factor))',
    inputs,
    steps,
    rounding: 'Each weight to 4 decimals half up, then the sum to 4 decimals half up',
    provenance: 'recorded',
    provenanceNote: 'The factors were recorded when the runbook was chosen.',
    caveats,
  };
}
