/**
 * Round 19 (EVR, SPEC 5.5): the events share of the AI budget in words.
 *
 * Investigations of event clusters stop once the AI spend (chat excluded, alert spend
 * included) reaches `budget.events_share` of a ceiling, so alerts keep the rest. One
 * sentence per state, read by the Budget card, the Case Manager's bulk Reinvestigate
 * confirm and the case's waiting words. Amounts appear only when the server sent them
 * (a viewer with `cost:view`). Pure apart from the clock helpers; nothing here decides
 * anything (#3).
 */
import { fmtMoney } from './format';
import { formatClock, zoneLabel, type ViewerZone } from './time';
import type { EventsShareStatus } from './types';

/** A share as a whole percentage ("60%"). */
export function sharePercent(share: number | null | undefined): string {
  const value = typeof share === 'number' && Number.isFinite(share) ? share : 0.6;
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

/** The next UTC midnight after `now` (epoch ms): when the daily window turns. */
export function nextUtcMidnight(now: number = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

/**
 * When the daily window turns, in the viewer's zone with the zone named, then in UTC:
 * "05:30 UTC+5:30 (00:00 UTC)"; a viewer reading UTC gets "00:00 UTC" once.
 */
export function dailyResetText(zone: ViewerZone, now: number = Date.now()): string {
  const at = nextUtcMidnight(now);
  const local = `${formatClock(at, { zone, seconds: false })} ${zoneLabel(zone, at)}`;
  const utc = `${formatClock(at, { zone: 'utc', seconds: false })} UTC`;
  // A viewer on UTC (or a local zone at offset 0) reads one time, not the same one twice.
  if (zone === 'utc') return utc;
  return new Date(at).getTimezoneOffset() === 0 ? local : `${local} (${utc})`;
}

export interface EventsShareSentenceInput {
  share: EventsShareStatus;
  /** The daily ceiling (`budget.daily_usd`), when known. */
  dailyCap?: number | null;
  /** The 30-day ceiling (`budget.monthly_usd`), when known. */
  monthlyCap?: number | null;
  zone: ViewerZone;
  now?: number;
}

function money(value: number | null | undefined): string | null {
  return typeof value === 'number' && Number.isFinite(value) ? fmtMoney(value) : null;
}

/** The share's state in one sentence (two in warn mode), as SPEC 5.5 words it. */
export function eventsShareSentence({ share, dailyCap, monthlyCap, zone, now = Date.now() }: EventsShareSentenceInput): string {
  const p = sharePercent(share.share);
  if (share.reason === 'off') return 'The budget is off, so the event share does not apply.';
  if (share.reason === 'share_off') return 'Event investigations can use the whole budget.';
  if (share.reason === 'no_ceiling') return 'No daily or 30-day ceiling is set, so the event share does not apply.';
  const limit = money(share.limit_usd);
  let sentence: string;
  if (share.reached && share.window === 'monthly') {
    sentence = limit
      ? `Event investigations stopped at ${p} of the 30-day budget (${limit}). They start again as older spend leaves the 30-day window, or with a higher budget.`
      : `Event investigations stopped at ${p} of the 30-day budget. They start again as older spend leaves the 30-day window, or with a higher budget.`;
  } else if (share.reached) {
    const at = share.reached_at ? ` at ${formatClock(share.reached_at, { zone, seconds: false })} ${zoneLabel(zone, share.reached_at)}` : '';
    const amount = limit ? ` (${limit})` : '';
    sentence =
      `Event investigations stopped${at} at ${p} of today's budget${amount}. ` +
      `New ones wait until ${dailyResetText(zone, now)} or a higher budget.`;
  } else if (share.window === 'monthly') {
    const cap = money(monthlyCap);
    sentence =
      limit && cap
        ? `Event investigations can start until the 30-day AI spend reaches ${limit} (${p} of ${cap}).`
        : `Event investigations can start until the 30-day AI spend reaches ${p} of the 30-day budget.`;
  } else {
    const cap = money(dailyCap);
    sentence =
      limit && cap
        ? `Event investigations can start until today's AI spend reaches ${limit} (${p} of ${cap}).`
        : `Event investigations can start until today's AI spend reaches ${p} of the daily budget.`;
  }
  if (share.reason === 'warn_mode') {
    sentence += ' The budget only warns, but this share still stops event investigations.';
  }
  return sentence;
}

/** The Explain sentence the share's figures carry (SPEC 5.5). */
export const EVENTS_SHARE_EXPLAIN =
  'A run already started finishes, so spend can pass the share by the runs in progress. Chat is outside the budget.';
