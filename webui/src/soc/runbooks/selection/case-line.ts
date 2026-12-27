/**
 * The few words a case page shows about a selection method outside Why this runbook (Round 21,
 * R21-RBS SPEC 8.5 and 9.8): the strip's attachment line, the Summary chip and the
 * investigation inputs row, and the reader of the selection record a run carries.
 *
 * Its own small module, imported only by modules the case pages load anyway (the run model,
 * the Summary and the investigation inputs), so it lands in their existing chunk. The rest of
 * the selection words (`method-words.ts`) are reached only from lazy chunks, which keeps the
 * entry chunk's preload map unchanged (zero entry bytes). It imports nothing from the
 * selection kit for that reason; `__tests__/method-words.test.ts` pins its labels to the
 * kit's.
 *
 * Plain functions over plain values. Rule names and titles are untrusted data: callers render
 * what these return as text nodes (#9).
 */
import type { RunbookSelectionRecord } from '@/lib/types-runbooks';

/** The Summary chip and the inputs row word for a pick that went to people only (9.8). */
export const PEOPLE_ONLY_CHIP = 'For people only';

/** The Summary chip labels (9.8), the same words as the kit's `METHOD_CHIP`. */
export const CASE_METHOD_CHIP = Object.freeze({
  scored: 'Weighted score',
  similar: 'Similar description',
  ai_shortlist: 'AI picks',
} as const);

/** The strip's words for each method other than Rules (9.8). */
const STRIP_CHOSEN_BY = Object.freeze({
  scored: 'Chosen by Weighted score',
  similar: 'Chosen by Similar description',
  ai_shortlist: 'Chosen by the AI from a shortlist',
} as const);

type OtherMethod = keyof typeof STRIP_CHOSEN_BY;

function otherMethod(value: unknown): OtherMethod | null {
  return value === 'scored' || value === 'similar' || value === 'ai_shortlist' ? value : null;
}

/** Whether a stored record is shaped like one (an older run has none). */
export function isSelectionRecord(value: unknown): value is RunbookSelectionRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return typeof r.method === 'string' && typeof r.posture === 'string';
}

/** The selection record an automatic run carries in `attached_reason.selection`, if any. */
export function selectionOfReason(reason: unknown): RunbookSelectionRecord | null {
  if (!reason || typeof reason !== 'object') return null;
  const sel = (reason as Record<string, unknown>).selection;
  return isSelectionRecord(sel) ? sel : null;
}

/**
 * The strip's attachment words for an automatic run with a selection record (8.5): Rules reads
 * "Matched automatically" as before (RBS-D22); AI picks decided by code names the method that
 * decided.
 */
export function stripLine(record: Pick<RunbookSelectionRecord, 'method' | 'posture' | 'decided_by'>): string {
  if (record.posture === 'people_only') return 'Attached for people only';
  const method = otherMethod(record.method);
  if (!method) return 'Matched automatically';
  if (method === 'ai_shortlist' && record.decided_by && record.decided_by !== 'ai_shortlist') {
    const decided = otherMethod(record.decided_by);
    return decided ? STRIP_CHOSEN_BY[decided] : 'Chosen by Rules';
  }
  return STRIP_CHOSEN_BY[method];
}

/** The Summary chip (RBS-D22): only for a method other than Rules, or a people-only pick. */
export function summaryChip(record: Pick<RunbookSelectionRecord, 'method' | 'posture'> | null | undefined): string | null {
  if (!record) return null;
  if (record.posture === 'people_only') return PEOPLE_ONLY_CHIP;
  const method = otherMethod(record.method);
  return method ? CASE_METHOD_CHIP[method] : null;
}

/** The investigation inputs row for a people-only pick (8.5). */
export function peopleOnlyInputDetail(reason: string): string {
  return `The latest run chose this runbook for people only; the investigator was not given it.${reason ? ` Chosen because: ${reason}` : ''}`;
}
