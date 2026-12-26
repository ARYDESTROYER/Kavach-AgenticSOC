/**
 * Round 19 SRC (sources SPEC 5.1): one reading of a source's state for the list, the page
 * header and the Overview, so the three never disagree. Pure: no React, no request.
 *
 * Every reason is a server sentence (`status_reason`, a finding) shown as plain text (#9),
 * or one of the fixed sentences below. A push source that has received nothing yet is
 * "Listening", never "Connection failed" (S8).
 */
import type { SourceHealthRow, SourceInstance } from '@/lib/types';
import type { SourceInsights } from '@/lib/types-sources';
import type { StatusTone } from '@/design-system/status-dot';

export type SourceStatusKind = 'disabled' | 'error' | 'silent' | 'ready' | 'active' | 'listening' | 'idle';

export interface SourceStatusReading {
  kind: SourceStatusKind;
  /** The status word (Disabled, Error, Silent, Ready, Active, Listening, Idle). */
  word: string;
  /** The reason under the word, plain text; set for Error, Silent and a warning finding. */
  reason: string | null;
  tone: StatusTone;
  /** True when a warning finding rides on an otherwise healthy status. */
  warning: boolean;
}

export const STATUS_WORDS: Record<SourceStatusKind, string> = {
  disabled: 'Disabled',
  error: 'Error',
  silent: 'Silent',
  ready: 'Ready',
  active: 'Active',
  listening: 'Listening',
  idle: 'Idle',
};

/** Sort order: problems first. */
export const STATUS_ORDER: Record<SourceStatusKind, number> = {
  error: 0,
  silent: 1,
  listening: 2,
  active: 3,
  ready: 4,
  idle: 5,
  disabled: 6,
};

const TONE: Record<SourceStatusKind, StatusTone> = {
  disabled: 'neutral',
  error: 'critical',
  silent: 'warning',
  ready: 'neutral',
  active: 'neutral',
  listening: 'neutral',
  idle: 'neutral',
};

export const SILENT_REASON = 'No recent events: the source may have stopped sending.';
export const POLL_FAILED_REASON = 'The last poll failed.';

function isPush(source: Pick<SourceInstance, 'ingest_mode'>, health?: SourceHealthRow): boolean {
  if (health?.kind === 'push') return true;
  if (health?.kind === 'pull') return false;
  return Boolean(source.ingest_mode) && source.ingest_mode !== 'pull';
}

/** Whether a source receives (a push receiver) rather than polls. */
export function isPushSource(source: Pick<SourceInstance, 'ingest_mode'>, health?: SourceHealthRow): boolean {
  return isPush(source, health);
}

function receivedNothing(h: SourceHealthRow): boolean {
  return !(h.events_24h ?? 0) && !(h.last_event_millis ?? 0) && !(h.buffer_depth ?? 0) && !(h.events_per_min ?? 0);
}

/** The reading of one source from its configuration and its health row. */
export function readSourceStatus(source: SourceInstance, health?: SourceHealthRow): SourceStatusReading {
  const make = (kind: SourceStatusKind, reason: string | null = null, warning = false): SourceStatusReading => ({
    kind,
    word: STATUS_WORDS[kind],
    reason,
    tone: warning && TONE[kind] === 'neutral' ? 'warning' : TONE[kind],
    warning,
  });
  if (source.enabled === false) return make('disabled');
  if (!health) return make('idle');
  const findings = health.findings ?? [];
  const firstError = findings.find((f) => f.level === 'error');
  if (firstError) return make('error', health.status_reason || firstError.sentence);
  if (health.last_poll_ok === false || health.healthy === false) {
    return make('error', health.status_reason || POLL_FAILED_REASON);
  }
  if (health.silent === true) return make('silent', health.status_reason || SILENT_REASON);
  const warning = findings.find((f) => f.level === 'warning');
  const warn = (kind: SourceStatusKind) => (warning ? make(kind, warning.sentence, true) : make(kind));
  if (health.state === 'static') return warn('ready');
  if (isPush(source, health) && receivedNothing(health) && health.receiver?.state !== 'retrying') return warn('listening');
  if (health.last_poll_ok === true || (health.events_per_min ?? 0) > 0 || health.buffer_depth > 0) return warn('active');
  if ((health.events_24h ?? 0) > 0) return warn('active');
  return warn('idle');
}

/** The newest event time of a source in epoch ms, 0 when none is known. */
export function lastEventMillis(health?: SourceHealthRow): number {
  if (!health) return 0;
  if ((health.last_event_millis ?? 0) > 0) return health.last_event_millis as number;
  if (health.last_poll_millis > 0) return health.last_poll_millis;
  return 0;
}

export type LastTestKind = 'ready' | 'warnings' | 'problems' | 'incomplete' | 'none';

export interface LastTestReading {
  kind: LastTestKind;
  word: string;
  /** ISO time of the test, when there is one. */
  at: string | null;
  /** The configuration changed since the stored test. */
  changed: boolean;
}

/** The "Last test" cell: "Ready", "N warnings", "N problems", "Incomplete" or "Not tested". */
export function readLastTest(health?: SourceHealthRow): LastTestReading {
  const t = health?.last_test;
  if (!t) return { kind: 'none', word: 'Not tested', at: null, changed: false };
  const changed = Boolean(t.stale) || Boolean(health?.config_hash && t.config_hash && t.config_hash !== health.config_hash);
  const counts = t.counts ?? {};
  const n = (key: string) => Number(counts[key] ?? 0) || 0;
  let word: string;
  switch (t.overall) {
    case 'ready':
      word = 'Ready';
      break;
    case 'warnings':
      word = plural(n('warn'), 'warning');
      break;
    case 'problems':
      word = plural(n('fail'), 'problem');
      break;
    default:
      word = 'Incomplete';
  }
  return { kind: t.overall, word, at: t.finished_at ?? null, changed };
}

/** "1 warning", "3 warnings" (a count of at least one). */
export function plural(n: number, noun: string): string {
  const count = Math.max(n, 1);
  return `${count.toLocaleString('en-GB')} ${noun}${count === 1 ? '' : 's'}`;
}

/** The overall test word and sentence of the Test panel's summary bar. */
export function overallSentence(
  overall: 'ready' | 'warnings' | 'problems' | 'incomplete',
  counts: Partial<Record<string, number>>,
): { word: string; sentence: string } {
  const n = (key: string) => Number(counts[key] ?? 0) || 0;
  switch (overall) {
    case 'ready':
      return { word: 'Ready', sentence: 'Ready' };
    case 'warnings':
      return { word: 'Warnings', sentence: `Works, with ${plural(n('warn'), 'warning')}` };
    case 'problems':
      return { word: 'Problems', sentence: `Not ready: ${plural(n('fail'), 'problem')} to fix` };
    default:
      return { word: 'Incomplete', sentence: 'Incomplete: the test stopped early' };
  }
}

/** Sources whose key has more access than allowed, and those whose key was lost at restart. */
export function keyBanners(rows: SourceHealthRow[]): { tooPowerful: SourceHealthRow[]; lost: SourceHealthRow[] } {
  const tooPowerful = rows.filter(
    (r) => r.key_posture?.status === 'too_powerful' || (r.findings ?? []).some((f) => f.code === 'key_too_powerful'),
  );
  const lost = rows.filter(
    (r) => (r.secret_lost?.length ?? 0) > 0 || (r.findings ?? []).some((f) => f.code === 'credential_lost'),
  );
  return { tooPowerful, lost };
}

/** "Need attention": sources in Error or Silent, or with a key finding. */
export function needsAttention(source: SourceInstance, health?: SourceHealthRow): boolean {
  const reading = readSourceStatus(source, health);
  if (reading.kind === 'error' || reading.kind === 'silent') return true;
  return (health?.findings ?? []).some((f) => f.code === 'key_too_powerful' || f.code === 'credential_lost');
}

/** The seven page tab words, in order, and which a source kind shows. */
export const SOURCE_TABS = ['overview', 'feeds', 'fields', 'events', 'test', 'configuration', 'history'] as const;
export type SourceTab = (typeof SOURCE_TABS)[number];

export const SOURCE_TAB_LABELS: Record<SourceTab, string> = {
  overview: 'Overview',
  feeds: 'Feeds',
  fields: 'Fields',
  events: 'Events',
  test: 'Test',
  configuration: 'Configuration',
  history: 'History',
};

/** Pull sources show every tab; push sources have no feeds or field checks. */
export function tabsFor(push: boolean): SourceTab[] {
  return push ? ['overview', 'events', 'test', 'configuration', 'history'] : [...SOURCE_TABS];
}

/** A hash tab word, or `overview` for anything else (another word opens Overview). */
export function tabFromWord(word: string | undefined, push: boolean): SourceTab {
  const tabs = tabsFor(push);
  return tabs.includes(word as SourceTab) ? (word as SourceTab) : 'overview';
}

/* ------------------------------------------------- held back and read position --- */

type FeedRow = SourceInsights['feeds'][number];

/**
 * How far ahead of now a time is, as the server's `ahead_text` says it (Round 21, FIX-D8):
 * rounded down, never below one minute; minutes under an hour, hours under two days, then
 * days.
 */
export function aheadText(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  if (total < 3600) return plural(Math.max(1, Math.floor(total / 60)), 'minute');
  if (total < 2 * 86_400) return plural(Math.floor(total / 3600), 'hour');
  return plural(Math.floor(total / 86_400), 'day');
}

/**
 * The events a source's feeds hold until their time, summed (FIX-D6): `null` when no feed has
 * a count above 0 (not counted since the backend started, Demo mode, an ignored feed, or an
 * older server), so nothing is said.
 */
export function heldBackTotal(feeds: readonly FeedRow[] | null | undefined): { count: number; atLeast: boolean } | null {
  let count = 0;
  let atLeast = false;
  for (const f of feeds ?? []) {
    const held = f.held_back;
    if (!held || !(held.count > 0)) continue;
    count += held.count;
    atLeast = atLeast || Boolean(held.at_least);
  }
  return count > 0 ? { count, atLeast } : null;
}

/** The largest read position ahead of now among the feeds (FIX-D5), or `null` when none is. */
export function cursorAhead(feeds: readonly FeedRow[] | null | undefined): number | null {
  let most: number | null = null;
  for (const f of feeds ?? []) {
    const s = f.cursor_ahead_seconds;
    if (typeof s === 'number' && Number.isFinite(s) && s > 0) most = most == null ? s : Math.max(most, s);
  }
  return most;
}

/** "{n} events dated in the future are held until their time." (SRC SPEC 6.6, About panel). */
export function heldBackSentence(held: { count: number; atLeast: boolean }): string {
  const n = held.count.toLocaleString('en-GB');
  // One count decides the noun and the verb together ("At least 1 event ... is held"), the
  // same rule as the Feeds tab's sentence.
  const one = held.count === 1;
  return `${held.atLeast ? 'At least ' : ''}${n} ${one ? 'event' : 'events'} dated in the future ${one ? 'is' : 'are'} held until ${one ? 'its' : 'their'} time.`;
}
