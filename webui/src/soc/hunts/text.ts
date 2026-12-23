/**
 * The Hunts page's words (Round 20, HUNT SPEC 6.5 and 4.6): every state, outcome, reason and
 * label the page prints, in one place so the tests read the same sentences. Plain data and
 * small pure helpers; lazy only (the Hunts chunk).
 *
 * The review's own dates (the reviewed date, the fire date) are calendar days in the review's
 * time zone, an IANA name the plan holds ("Europe/London"); they are printed as days with that
 * zone named once ("Tuesday 15 Dec 2026 (Europe/London)"). An instant (started, finished,
 * graded) goes through `@/lib/time` in the viewer's zone, zone printed.
 */
import { fmtNumber } from '@/lib/format';
import type {
  HuntAiNote,
  HuntDayRecord,
  HuntGrade,
  HuntLeadState,
  HuntMethodFamily,
  HuntReport,
  HuntReportSummary,
  HuntScheduleState,
  HuntScoreComponent,
  HuntSlotResult,
  HuntSourceScope,
  HuntTelemetryFinding,
} from '@/lib/types-hunts';

export const PAGE_TITLE = 'Hunts';

export const PAGE_HELP =
  'The daily event review: every morning it reads the previous day’s event logs, finds leads by code and writes a report with the exact queries. Grade leads, open a case from one, or hide a lead you know is benign.';

/** The four tabs, in order. */
export const HUNT_TABS = ['reports', 'leads', 'schedule', 'metrics'] as const;
export type HuntTab = (typeof HUNT_TABS)[number];
export const TAB_LABELS: Record<HuntTab, string> = {
  reports: 'Reports',
  leads: 'Leads',
  schedule: 'Schedule',
  metrics: 'Metrics',
};

/** The tab a hash word names, Reports for anything else. */
export function tabFromWord(word: string | undefined): HuntTab {
  return (HUNT_TABS as readonly string[]).includes(word ?? '') ? (word as HuntTab) : 'reports';
}

/* ------------------------------------------------------------------ dates -- */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function dateParts(date: string | null | undefined): { y: number; m: number; d: number; wd: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? '');
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return Number.isFinite(wd) ? { y, m: mo, d, wd } : null;
}

/** A calendar day of the review ("15 Dec 2026"); the text itself when it is not a date. */
export function reviewDay(date: string | null | undefined): string {
  const p = dateParts(date);
  return p ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : String(date ?? '');
}

/** The weekday of a calendar day ("Tuesday"), or an empty string. */
export function weekdayOf(date: string | null | undefined): string {
  const p = dateParts(date);
  return p ? WEEKDAYS[p.wd] : '';
}

/** "Tuesday 15 Dec 2026". */
export function weekdayDay(date: string | null | undefined): string {
  const w = weekdayOf(date);
  return w ? `${w} ${reviewDay(date)}` : reviewDay(date);
}

/** The short weekday ("Tue"). */
export function shortWeekday(date: string | null | undefined): string {
  return weekdayOf(date).slice(0, 3);
}

/** A local `YYYY-MM-DD HH:MM` of the review's zone split into its day and time. */
export function splitLocal(local: string | null | undefined): { date: string; time: string } {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(local ?? '');
  return m ? { date: m[1], time: m[2] } : { date: '', time: '' };
}

/* ------------------------------------------------------------- the schedule -- */

/**
 * The zone the review runs in: the plan's own, else the one the schedule names (the SLA
 * policy's when the plan leaves it empty), else UTC.
 */
export function scheduleZone(schedule: Pick<HuntScheduleState, 'plan' | 'zone'> | null | undefined): string {
  return schedule?.plan?.schedule?.timezone || schedule?.zone || 'UTC';
}

/** The state chip's words ("On · next run Thu 06:00 (UTC)"). */
export function nextRunShort(local: string | null | undefined, zone: string | null | undefined): string {
  const { date, time } = splitLocal(local);
  if (!date) return '';
  return `${shortWeekday(date)} ${time} (${zone ?? 'UTC'})`;
}

/** "Thursday 17 Dec 2026 at 06:00 (UTC)". */
export function nextRunLong(local: string | null | undefined, zone: string | null | undefined): string {
  const { date, time } = splitLocal(local);
  if (!date) return '';
  return `${weekdayDay(date)} at ${time} (${zone ?? 'UTC'})`;
}

export const RUNNING_TOOLTIP = 'A daily event review is running.';
export const DEMO_SENTENCE = 'These reports are computed from the Demo events and cannot be changed.';
export const DEMO_DISABLED_REASON = 'Demo mode: these reports cannot be changed.';
export const REVISION_CONFLICT = 'Someone changed the daily event review a moment ago.';
export const LOAD_ERROR = 'The daily event review could not be loaded.';
export const STORE_DOWN = 'The daily event review’s store cannot be read right now. Try again in a minute.';
export const NO_SOURCES_READ =
  'You can see counts and entity values. Ask for permission to read sources to see the events.';

export const NEVER_RUN = {
  title: 'No daily event review yet',
  body: 'Every morning the review reads the previous day’s event logs, finds leads by code and writes a report. It is off until someone who manages it turns it on.',
  action: 'Set up the review',
  ask: 'Ask a SOC manager to turn it on.',
} as const;

export const OFF_BANNER = 'The daily event review is off. Reports from earlier runs are kept for 90 days.';

/** "The first review runs Thursday 17 Dec 2026 at 06:00 (UTC) and covers Wednesday 16 Dec 2026." */
export function firstRunSentence(local: string, zone: string, reviewed: string): string {
  const { date, time } = splitLocal(local);
  return `The first review runs ${weekdayDay(date)} at ${time} (${zone}) and covers ${weekdayDay(reviewed)}.`;
}

/* --------------------------------------------------------------- outcomes -- */

/** A report's state as its mark says it (the day list and the header). */
export type ReportMark = 'succeeded' | 'partial' | 'failed' | 'missed' | 'running';

export const REPORT_MARK_WORDS: Record<ReportMark, string> = {
  succeeded: 'Succeeded',
  partial: 'Partial',
  failed: 'Failed',
  missed: 'Missed',
  running: 'Running',
};

export const REPORT_MARK_TONE: Record<ReportMark, 'success' | 'warning' | 'critical' | 'neutral' | 'info'> = {
  succeeded: 'success',
  partial: 'warning',
  failed: 'critical',
  missed: 'neutral',
  running: 'info',
};

/** The sentence a run ended with (`failure_code`, 4.6). */
export const FAILURE_SENTENCES: Record<string, string> = {
  hunt_owner_lost: 'The review’s owner can no longer run it.',
  hunt_owner_unverified: 'The review could not check that its owner can still run it.',
  hunt_time_limit: 'The run reached its time limit.',
  hunt_no_readable_source: 'No selected source could be read.',
  hunt_plan_over_cap: 'The plan needs more reads than the review allows per run.',
  hunt_store_unavailable: 'The report could not be saved.',
  hunt_job_lost: 'The run’s background job is no longer in the jobs list.',
  hunt_superseded: 'A newer run replaced this one.',
  cancelled: 'The run was cancelled.',
};

export function failureSentence(code: string | null | undefined, minutes?: number): string {
  if (code === 'hunt_time_limit' && minutes) return `The run reached its ${minutes} minute limit.`;
  return FAILURE_SENTENCES[code ?? ''] ?? 'The run stopped before it finished.';
}

/** A missed day's reason (4.6). The `{time}` reads the claim's time when the day has one. */
export function missedSentence(reason: string | null | undefined, time: string): string {
  const at = time || 'the fire time';
  switch (reason) {
    case 'backend_down':
      return `The backend was not running at ${at}.`;
    case 'gated_setup':
      return `Setup was not finished at ${at}.`;
    case 'gated_kill_switch':
      return `The emergency stop was on at ${at}.`;
    case 'demo':
      return `Demo mode was on at ${at}.`;
    case 'owner_lost':
      return 'The review was paused (no owner).';
    case 'owner_unverified':
      return `Its owner could not be checked until ${at}.`;
    case 'busy':
      return `A manual run was still running until ${at}.`;
    case 'no_sources':
      return 'None of its sources remain.';
    default:
      return 'The review did not run.';
  }
}

/** "The review of Tuesday 15 Dec 2026 did not run. {sentence}" */
export function missedLine(day: HuntDayRecord, time: string): string {
  return `The review of ${weekdayDay(day.reviewed_date)} did not run. ${missedSentence(day.reason, time)}`;
}

/** The words of a run's partial flags. */
export const PARTIAL_FLAG_WORDS: Record<string, string> = {
  read_limit: 'the read limit was reached',
  time_limit: 'the time limit was reached',
  slot_failed: 'a method failed',
  slot_interrupted: 'a method was interrupted',
};

/** The words of the trimming steps a stored report took (4.8). */
export const TRIM_WORDS: Record<string, string> = {
  score_details: 'Score details were shortened to fit the report.',
  ai_notes: 'AI notes were shortened to fit the report; the full notes are in the audit log.',
  event_refs: 'Some event references were dropped to fit the report.',
  missing_fields: 'Missing field lists were shortened to fit the report.',
  query_texts: 'Query texts were shortened to fit the report; every query is in the audit log.',
  candidates: 'Random review candidates were dropped to fit the report.',
  telemetry: 'Telemetry findings were dropped to fit the report.',
  strata: 'Strata were dropped to fit the report.',
  last_resort: 'Free text was halved to fit the report.',
};

/** The one-line summary of a finished report (6.5). */
export function reportSummaryLine(
  r: Pick<HuntReportSummary, 'leads' | 'new_leads' | 'data_problems' | 'reviewed_date' | 'zone' | 'failure_code'> & { state?: HuntReportSummary['state'] },
  extra?: { gaps?: string },
): string {
  const leads = r.leads ?? 0;
  const fresh = r.new_leads ?? 0;
  const problems = r.data_problems ?? 0;
  if (r.state === 'failed') return `Did not finish: ${failureSentence(r.failure_code)}`;
  if (r.state === 'partial') return `Finished with gaps: ${extra?.gaps || 'some reads could not be made'}. ${plural(leads, 'lead')}.`;
  if (r.state === 'running') return `Reviewing ${reviewDay(r.reviewed_date)} (${r.zone}).`;
  if (!leads) {
    return `No leads for ${reviewDay(r.reviewed_date)}. This is not a sign that nothing happened: the review samples and counts, and does not see everything.`;
  }
  return `${plural(leads, 'lead')} (${fresh} new), ${plural(problems, 'data problem')}.`;
}

/** A full report's counts as its index row carries them (data problems as the run counts them). */
export function reportCounts(r: Pick<HuntReport, 'leads' | 'slots' | 'sources' | 'telemetry'>): { leads: number; new_leads: number; data_problems: number } {
  const leads = r.leads ?? [];
  const failed = new Set((r.slots ?? []).flatMap((s) => (s.sources_failed ?? []).map((f) => f.source_id)));
  for (const s of r.sources ?? []) if (!s.read) failed.add(s.source_id);
  return { leads: leads.length, new_leads: leads.filter((l) => l.new).length, data_problems: failed.size + (r.telemetry ?? []).length };
}

/** The gaps of a partial report as words ("the read limit was reached and a method failed"). */
export function gapsText(report: Pick<HuntReport, 'partial_flags' | 'slots' | 'sources'>): string {
  const parts: string[] = [];
  for (const flag of report.partial_flags ?? []) {
    const w = PARTIAL_FLAG_WORDS[flag];
    if (w && !parts.includes(w)) parts.push(w);
  }
  for (const source of report.sources ?? []) {
    if (!source.read && source.skipped_reason && source.skipped_reason !== 'no_event_feed') {
      parts.push(`${source.name || source.source_id} could not be read`);
    }
  }
  return joinWords(parts) || 'some reads could not be made';
}

/* ------------------------------------------------------------------ slots -- */

export const SLOT_OUTCOME_WORDS: Record<NonNullable<HuntSlotResult['outcome']>, string> = {
  validated: 'Validated',
  invalidated: 'Invalidated',
  inconclusive: 'Inconclusive',
  failed_no_data: 'Failed (no data)',
  not_run: 'Not run',
};

export const SLOT_OUTCOME_TONE: Record<NonNullable<HuntSlotResult['outcome']>, 'success' | 'info' | 'warning' | 'critical' | 'neutral'> = {
  validated: 'success',
  invalidated: 'info',
  inconclusive: 'warning',
  failed_no_data: 'critical',
  not_run: 'neutral',
};

export const NOT_RUN_WORDS: Record<string, string> = {
  read_limit: 'read limit',
  time_limit: 'time limit',
  off: 'turned off',
  no_ready_source: 'no source could be read',
  breaker: 'no source could be read',
  spend_limit: 'spend limit',
};

/** The slot number of lead triage (slot 7, REV-08). */
export const TRIAGE_SLOT = 7;

/** The sentence of a slot's outcome (6.5); slot 7 has its own words (STEP-3A section 5). */
export function slotOutcomeSentence(slot: Pick<HuntSlotResult, 'slot' | 'outcome' | 'not_run_reason' | 'missing_fields'>, names?: Record<string, string>): string {
  if (slot.slot === TRIAGE_SLOT && slot.outcome !== 'not_run') {
    if (slot.outcome === 'validated') return 'Wrote a note on each lead it read.';
    if (slot.outcome === 'inconclusive') return 'Wrote notes on some leads.';
    if (slot.outcome === 'invalidated') return 'No lead to read.';
  }
  switch (slot.outcome) {
    case 'validated':
      return 'Found what the hypothesis describes.';
    case 'invalidated':
      return 'Looked and found nothing that matches.';
    case 'inconclusive':
      return 'Found something, or could not read everything, but not enough to say.';
    case 'failed_no_data': {
      const gap = (slot.missing_fields ?? []).find((m) => (m.fields ?? []).length);
      if (!gap) return 'No source declares event logs.';
      return `Could not look: ${joinWords(gap.fields ?? [])} ${(gap.fields ?? []).length === 1 ? 'is' : 'are'} missing on ${names?.[gap.source_id] ?? gap.source_id}.`;
    }
    case 'not_run':
      return `Not run: ${NOT_RUN_WORDS[slot.not_run_reason ?? ''] ?? 'turned off'}.`;
    default:
      return '';
  }
}

/** The slots by number (HUNT SPEC 4.12.5b): the running chip and the metrics. */
export const SLOT_NAMES: Record<string, string> = {
  '1': 'Indicator sweep',
  '2': 'First-seen pairs',
  '3': 'Rare values',
  '4': 'Random review',
  '5': 'First library hunt',
  '6': 'Second library hunt',
  '7': 'Lead triage',
};

/**
 * The method label of a slot or a lead method (`random`, `first_seen`, a library hunt id): the
 * same words as `SLOT_NAMES`, so one method has one name on every tab.
 */
export const METHOD_WORDS: Record<string, string> = {
  indicators: SLOT_NAMES['1'],
  first_seen: SLOT_NAMES['2'],
  rare: SLOT_NAMES['3'],
  random: 'Random review',
  library: 'Library hunt',
  lead_triage: 'Lead triage',
};

export function methodWord(method: string, library?: Record<string, string>): string {
  return METHOD_WORDS[method] ?? library?.[method] ?? method;
}

/** The family a suppression is stored under (4.8.3). */
export function methodFamily(method: string): HuntMethodFamily {
  if (method === 'indicators' || method === 'first_seen' || method === 'rare' || method === 'random') return method;
  return 'library';
}

export const FAMILY_WORDS: Record<HuntMethodFamily, string> = {
  indicators: 'Indicator sweep',
  first_seen: SLOT_NAMES['2'],
  rare: SLOT_NAMES['3'],
  random: 'Random review',
  library: 'Library hunts',
};

/* ------------------------------------------------------------------ leads -- */

export const GRADE_WORDS: Record<HuntGrade, string> = {
  useful: 'Useful',
  benign: 'Benign',
  not_enough_information: 'Not enough information',
};

/** The keyboard shortcuts of the grades (only inside the Leads table, WCAG 2.1.4). */
export const GRADE_KEYS: Record<string, HuntGrade> = { '1': 'useful', '2': 'benign', '3': 'not_enough_information' };

export const LEAD_STATE_FILTER_WORDS: Record<HuntLeadState, string> = {
  open: 'Open',
  graded: 'Graded',
  promoted: 'Promoted to a case',
  suppressed: 'Suppressed',
};

/** A lead's state as one word or phrase (6.2): "Promoted to case 1042", "Suppressed until 12 Jan 2027". */
export function leadStateText(
  lead: { state?: HuntLeadState; grade?: HuntGrade | null; case_number?: string | null; case_id?: string | null; suppressed_until?: string | null },
  day: (value: string) => string,
): string {
  switch (lead.state) {
    case 'graded':
      return lead.grade ? GRADE_WORDS[lead.grade] : 'Graded';
    case 'promoted':
      return `Promoted to case ${lead.case_number || lead.case_id || ''}`.trim();
    case 'suppressed':
      return lead.suppressed_until ? `Suppressed until ${day(lead.suppressed_until)}` : 'Suppressed';
    default:
      return 'Open';
  }
}

export function leadStateTone(state: HuntLeadState | undefined, grade?: HuntGrade | null): 'success' | 'info' | 'warning' | 'neutral' | 'critical' {
  if (state === 'promoted') return 'info';
  if (state === 'suppressed') return 'neutral';
  if (state === 'graded') return grade === 'useful' ? 'success' : 'neutral';
  return 'warning';
}

/** "New today" or "Seen in 2 earlier reports since 11 Dec 2026". */
export function seenText(lead: { new?: boolean; earlier_reports?: number; first_report_date?: string | null }): string {
  if (lead.new || !lead.earlier_reports) return 'New today';
  const since = lead.first_report_date ? ` since ${reviewDay(lead.first_report_date)}` : '';
  return `Seen in ${plural(lead.earlier_reports, 'earlier report')}${since}`;
}

/** The score components' names (4.8.4). */
export const COMPONENT_WORDS: Record<HuntScoreComponent['name'], string> = {
  indicator: 'Known indicator',
  first_seen: 'First seen',
  first_seen_success: 'First seen, a successful sign-in',
  rarity: 'Rare value',
  library: 'Library hunt finding',
  fail_then_success: 'Failures, then a success',
  outside_hours: 'Outside its usual hours',
  busy: 'Unusually busy',
};

export const ENTITY_KIND_WORDS: Record<string, string> = {
  ip: 'Address',
  user: 'User',
  host: 'Host',
  domain: 'Domain',
  hash: 'Hash',
  url: 'URL',
  network: 'Network',
  value: 'Value',
};

/** The AI note's "Not triaged" sentences (`engine/hunt_triage.py` NOT_TRIAGED). */
export const NOT_TRIAGED_WORDS: Record<NonNullable<HuntAiNote['not_triaged_reason']>, string> = {
  read_limit: 'Not triaged: read limit',
  spend_limit: 'Not triaged: the daily review’s spend limit is reached',
  headroom: 'Not triaged: the AI budget is nearly used',
  failed: 'Not triaged: the investigation did not finish',
  off: 'Not triaged: lead triage is off',
};

/* ---------------------------------------------------------------- sources -- */

/** Why a source was not read (the scope strip). */
export function skipText(source: Pick<HuntSourceScope, 'skipped_reason' | 'name' | 'source_id'>): string {
  const name = source.name || source.source_id;
  switch (source.skipped_reason) {
    case 'no_event_feed':
      return `${name} declares no Events feed, so the review does not read it. Declare one on its Feeds tab.`;
    case 'alerts_only':
      return `${name} declares only alerts, so the review does not read it.`;
    case 'health_error':
      return `${name} could not be reached.`;
    case 'not_permitted':
      return `The review’s owner may not read ${name}.`;
    case 'deleted':
      return `${name} was removed.`;
    case 'breaker':
      return `${name} failed too often in this run, so the review stopped reading it.`;
    case 'not_browsable':
      return `${name} keeps only its newest 500 events, so it cannot be reviewed or browsed after that.`;
    case 'not_elasticsearch':
      return 'Not reviewed: the daily event review reads Elasticsearch sources and push sources only in this version.';
    default:
      return '';
  }
}

export const RING_AGED_OUT = (source: string) => `These events are no longer in ${source}'s newest 500.`;
export const NATIVE_AGED_OUT = (source: string) => `These events are no longer in ${source}.`;

/** A telemetry finding's sentence, or a generic one. */
export function telemetryText(t: HuntTelemetryFinding): string {
  if (t.sentence) return t.sentence;
  const where = t.field ? `${t.field} on ${t.source_id}` : t.source_id;
  switch (t.kind) {
    case 'fill_drop':
      return `${where} is filled less often than in the last review.`;
    case 'clock_skew':
      return `Events on ${t.source_id} are stamped in the future.`;
    case 'late_data':
      return `Events on ${t.source_id} arrive late.`;
    default:
      return `A feed of ${t.source_id} went silent.`;
  }
}

/* ---------------------------------------------------------------- helpers -- */

/** The two formatters `ranLine` reads (a subset of `BoundTimeFormat`). */
export interface RunLineFormat {
  dayTime: (value: string) => string;
  range: (from: string, to: string) => string;
}

/**
 * When a report ran, once, with its zone once (Round 21 UIG2-D6), keyed on the run's state:
 * "Started 22 Dec 2026, 06:00 UTC" while it runs; "Ran 22 Dec 2026, 06:00 UTC" when it
 * finished under a minute after starting, else "Ran 22 Dec 2026, 06:00 to 06:14 UTC";
 * "Stopped" in place of "Ran" for a failed run; "..., end not recorded" for a run that is not
 * running and has no end. An older report without a state reads from `finished_at` alone.
 */
export function ranLine(
  report: { state?: string | null; started_at: string; finished_at?: string | null },
  t: RunLineFormat,
): string {
  const start = t.dayTime(report.started_at);
  const running = report.state ? report.state === 'running' : !report.finished_at;
  if (running) return `Started ${start}`;
  if (!report.finished_at) return `Started ${start}, end not recorded`;
  const verb = report.state === 'failed' ? 'Stopped' : 'Ran';
  const from = Date.parse(report.started_at);
  const to = Date.parse(report.finished_at);
  if (Number.isFinite(from) && Number.isFinite(to) && to - from < 60_000) return `${verb} ${start}`;
  return `${verb} ${t.range(report.started_at, report.finished_at)}`;
}

/** "1 lead", "3 leads". */
export function plural(n: number, word: string, many?: string): string {
  return `${fmtNumber(n)} ${n === 1 ? word : (many ?? `${word}s`)}`;
}

/** "a", "a and b", "a, b and c". */
export function joinWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * A report's header (6.2): the reviewed day for a scheduled run; for a manual one the end of
 * its 24 hours, an instant `dayTime` prints in the viewer's zone with the zone named.
 */
export function reportTitle(r: Pick<HuntReport, 'kind' | 'reviewed_date' | 'zone' | 'window'>, dayTime: (v: string) => string): string {
  if (r.kind === 'manual') return `Manual run, last 24 hours to ${dayTime(r.window.to)}`;
  return `Daily event review of ${weekdayDay(r.reviewed_date)} (${r.zone})`;
}
