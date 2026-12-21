/**
 * The visible name of a job kind on the Jobs page (lazy; kept out of `jobs.ts`, which the
 * entry chunk carries): its words, except the daily event review's run (Round 20, HUNT SPEC
 * 6.1), which is named as the review it is. A `hunt_run` never raises a toast or a generic
 * Inbox row, so the Jobs page is where its name shows.
 */
import { humanizeToken } from '@/lib/format';

export function jobKindLabel(kind?: string | null): string {
  return kind === 'hunt_run' ? 'Daily event review' : humanizeToken(String(kind || ''));
}
