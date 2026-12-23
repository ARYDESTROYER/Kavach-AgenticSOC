/**
 * The short summary a selection record gives in the Why this runbook popover (Round 21,
 * R21-RBS SPEC 8.4 and 9.3): the method line, one sentence from the record, the exact-match
 * line, the posture worded as an attachment, and whether the runbook guided the investigation.
 * Nothing here loads data or opens a floating layer; the detail is in the details sheet.
 *
 * Every string the record holds (rule names, the AI's reason) is case data or AI text and
 * renders as text (#9).
 */
import type { RunbookSelectionRecord } from '@/lib/types-runbooks';

import {
  AI_NONE_LINE,
  AI_REUSED_LINE,
  EXACT_MATCH_LINE,
  aiChoiceLine,
  aiFailureLine,
  asMethod,
  decidedByCodeLine,
  guidanceLine,
  methodLine,
  postureLine,
  scoredSummary,
  similarSummary,
} from './method-words';

/** The first line: which method chose, or why AI picks did not need the AI or could not answer. */
export function selectionLead(record: RunbookSelectionRecord): string {
  const method = asMethod(record.method);
  if (method === 'ai_shortlist') {
    const decided = asMethod(record.decided_by ?? 'ai_shortlist');
    if (record.fallback_reason && decided !== 'ai_shortlist') return aiFailureLine(record.fallback_reason, decided);
    if (decided !== 'ai_shortlist') return decidedByCodeLine(decided);
  }
  return methodLine(method);
}

/** The record's one summary sentence, or null (Rules, or nothing recorded). */
export function selectionSentence(record: RunbookSelectionRecord, title: string): string | null {
  const method = asMethod(record.method);
  if (method === 'scored' && typeof record.score === 'number') return scoredSummary(record.score, record.bar);
  if (method === 'similar' && typeof record.score === 'number') return similarSummary(record.score, record.runner_up_score);
  if (method === 'ai_shortlist') {
    const ai = record.ai;
    const decided = asMethod(record.decided_by ?? 'ai_shortlist');
    if (decided !== 'ai_shortlist') {
      return decided === 'scored' && typeof record.score === 'number' ? scoredSummary(record.score, record.bar) : null;
    }
    if (ai?.outcome === 'reused') return AI_REUSED_LINE;
    if (ai?.outcome === 'none') return AI_NONE_LINE;
    if (ai?.outcome === 'answered') return aiChoiceLine(title, ai.confidence ?? null);
  }
  return null;
}

export interface WhySelectionProps {
  record: RunbookSelectionRecord;
  /** The run's runbook title. */
  title: string;
  /** The current title of another runbook on the case, when the viewer has it. */
  titleOf?: (id: string) => string | null;
  /** Whether to show the summary sentence. The details sheet leaves it out, since its method
   *  section opens with the same sentence (the score there carries the explanation). */
  withSentence?: boolean;
}

/** The lines the popover adds for a run attached with a selection record. */
export function WhySelection({ record, title, titleOf, withSentence = true }: WhySelectionProps) {
  const method = asMethod(record.method);
  const sentence = method === 'rules' || !withSentence ? null : selectionSentence(record, title);
  const posture = postureLine(record.posture);
  const guided = record.guided_by ? (titleOf?.(record.guided_by) ?? null) : null;
  return (
    <div className="space-y-1 text-xs text-muted-foreground" data-why-selection={method}>
      <p className="text-sm font-medium text-foreground" data-why-method="">
        {selectionLead(record)}
      </p>
      {sentence ? <p className="tabular-nums">{sentence}</p> : null}
      {method !== 'rules' && record.exact_matches > 0 ? <p>{EXACT_MATCH_LINE}</p> : null}
      {posture ? <p data-why-posture={record.posture}>{posture}</p> : null}
      {record.basis === 'after_verdict' ? (
        <p data-why-guidance="">{guidanceLine(record.guided_investigation, record.guided_by, guided)}</p>
      ) : null}
    </div>
  );
}

export default WhySelection;
