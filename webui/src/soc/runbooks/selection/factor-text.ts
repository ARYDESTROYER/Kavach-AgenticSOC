/**
 * A selection record's factors in words and as bar rows (Round 21, R21-RBS SPEC 8.4): one home
 * for the popover, the details sheet and Other methods. Pure; values are recorded case data
 * and stay plain text (#9).
 */
import type { RunbookEntityType, RunbookSelectionFactor, RunbookSelectionRecord, SeverityLevel } from '@/lib/types-runbooks';
import { weightText } from '@/lib/explain/selection';
import { ENTITY_TYPE_LABEL, SEVERITY_WORD } from '@/soc/runbooks/shared/labels';

import type { FactorBarRow } from './FactorBars';
import { factorLabel } from './method-words';

/** One factor's label with the Console's words for entity types, sources and severities. */
export function factorText(factor: RunbookSelectionFactor): string {
  return factorLabel(factor, {
    entity: (v) => ENTITY_TYPE_LABEL[v as RunbookEntityType] ?? v,
    severity: (v) => SEVERITY_WORD[v as SeverityLevel] ?? v,
    source: (v) => (v.startsWith('type:') ? `type ${v.slice(5)}` : v),
  });
}

/** The factor rows of a Weighted score record, largest first as recorded. */
export function factorRows(record: RunbookSelectionRecord | null | undefined): FactorBarRow[] {
  return (record?.factors ?? []).map((factor, i) => ({
    key: `${factor.name}-${i}`,
    label: factorText(factor),
    value: Math.max(0, Number(factor.weight) || 0),
    text: weightText(Number(factor.weight) || 0),
  }));
}

/** Similar description's two closeness bars: the chosen runbook and the next one. */
export function closenessRows(
  record: RunbookSelectionRecord | null | undefined,
  chosenTitle: string,
  runnerUpTitle?: string | null,
): FactorBarRow[] {
  if (!record || typeof record.score !== 'number') return [];
  const rows: FactorBarRow[] = [{ key: 'chosen', label: chosenTitle, value: Math.max(0, record.score), text: record.score.toFixed(2) }];
  if (typeof record.runner_up_score === 'number') {
    rows.push({
      key: 'runner-up',
      label: runnerUpTitle || record.runner_up || 'The next runbook',
      value: Math.max(0, record.runner_up_score),
      text: record.runner_up_score.toFixed(2),
    });
  }
  return rows;
}

/** The technique ids a record names (technique and family factors), in recorded order. */
export function recordTechniques(record: RunbookSelectionRecord | null | undefined): string[] {
  const out: string[] = [];
  for (const factor of record?.factors ?? []) {
    if ((factor.name === 'technique' || factor.name === 'technique_family') && factor.value && !out.includes(factor.value)) {
      out.push(factor.value);
    }
  }
  return out;
}
