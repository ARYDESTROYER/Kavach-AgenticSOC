/**
 * The process line's words (Round 20 CHATUI D5, SPEC 5.4). Pure: no rendering, no
 * response strings beyond the engine's own step labels and normalised figures.
 *
 *   [mark] Counted cases, searched logs and more · 6 lookups · 4.1 s
 *
 * - **The "what"** names KINDS of work from the turn's TOOL steps that ended `ok`, in run
 *   order: the first two distinct labels, the second lowercased at its first letter unless
 *   its first word is an acronym ("IP reputation"), joined with ", ", and " and more" when
 *   further distinct labels exist. Model steps ("Thinking", "Writing the answer", the
 *   continuation notes) and failed, timed out, denied, skipped or stopped steps never name
 *   it: the run log names those. "and more" carries no number, so the line never puts two
 *   numbers side by side to be compared; the expanded log lists every step.
 * - **The figures** are `metaLead`'s words, unchanged from the Round 13 meta row ("6 lookups
 *   · 4.1 s", "Answered in 1.1 s", the outcome word first for a stopped, failed or partial
 *   turn), where lookups count every tool call.
 */
import type { ChatResponse } from '@/lib/types';
import { formatDuration, lookupCount, lookupsLabel, turnDurationMs } from './format';
import type { TurnOutcomeWord } from './notice-copy';
import type { RunLogStep } from './RunLog';

export type { TurnOutcomeWord };

/** "4 lookups · 6.2 s" (or "Answered in 1.1 s", or the outcome word first). */
export function metaLead(
  steps: readonly RunLogStep[],
  usage: ChatResponse['usage'] | null | undefined,
  outcome: TurnOutcomeWord | null,
): string | null {
  const lookups = lookupCount(steps);
  const duration = turnDurationMs(
    steps.flatMap((step) => (step.result ? [step.result] : [])),
    usage ?? null,
  );
  const time = duration !== null ? formatDuration(duration) : null;
  if (lookups > 0) return [outcome, lookupsLabel(lookups), time].filter(Boolean).join(' · ');
  if (time) return outcome ? `${outcome} · ${time}` : `Answered in ${time}`;
  return outcome;
}

/** A word that reads as an acronym: its second letter is a capital ("IP", "DNS", "MITRE"). */
function startsWithAcronym(label: string): boolean {
  const first = label.trim().split(/\s+/)[0] ?? '';
  return first.length >= 2 && /[A-Z]/.test(first.charAt(1));
}

/** The label lowercased at its first letter, unless it starts with an acronym. */
export function lowerFirst(label: string): string {
  if (!label || startsWithAcronym(label)) return label;
  return label.charAt(0).toLowerCase() + label.slice(1);
}

/**
 * The "what" of a settled turn from its tool steps (5.4), or `null` when no tool step
 * ended `ok` ("Answered in 1.1 s" then stands alone).
 */
export function processWhat(steps: readonly Pick<RunLogStep, 'kind' | 'status' | 'label'>[]): string | null {
  const labels: string[] = [];
  for (const step of steps) {
    if (step.kind !== 'tool' || step.status !== 'ok') continue;
    const label = step.label.trim();
    if (label && !labels.includes(label)) labels.push(label);
  }
  if (!labels.length) return null;
  const [first, second] = labels;
  const head = second ? `${first}, ${lowerFirst(second)}` : first;
  return labels.length > 2 ? `${head} and more` : head;
}

/** The figures as their own groups ("6 lookups", "4.1 s"; "Answered in 1.1 s"). */
export function processFigures(
  steps: readonly RunLogStep[],
  usage: ChatResponse['usage'] | null | undefined,
): string[] {
  const lead = metaLead(steps, usage, null);
  return lead ? lead.split(' · ') : [];
}
