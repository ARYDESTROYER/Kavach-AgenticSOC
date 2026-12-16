/**
 * Health (Round 20, HEALTH SPEC 6): the pure view model of the Health page. Words, captions,
 * the subsystem strip's context lines, the link targets and the grants that open them, and
 * the row values that are not one call to a formatter. No React, no request: the groups and
 * the tests read it.
 */
import { FEATURES, type NavPerm } from '@/soc/registry';
import { SECTION_META_BY_ID } from '@/soc/pages/settings/settings-sections-meta';
import type {
  HealthCheck,
  HealthCheckId,
  HealthLink,
  HealthSectionId,
  HealthSectionStateWord,
  RuntimeHealth,
  WorkerRow,
} from '@/lib/types-health';

import { BACKEND_WORDS, CADENCE_WORDS, SECTION_TITLES, workerLabel } from './copy';
import { formatDuration, formatMs, formatPercent, formatShare, plural } from './format';

/** The eight sections in page order. */
export const SECTION_ORDER: readonly HealthSectionId[] = [
  'application',
  'store',
  'sources',
  'ai',
  'background',
  'realtime',
  'caches',
  'audit',
];

/** The DOM id of a section's group (the anchor of `#/settings?s=health&a=health-<id>`). */
export const groupId = (section: HealthSectionId) => `health-${section}`;

/** A section's state, read from `summary.sections` (always eight, in page order). */
export function sectionState(health: RuntimeHealth, section: HealthSectionId): HealthSectionStateWord {
  return health.summary.sections.find((s) => s.id === section)?.state ?? 'not_measured';
}

/* ------------------------------------------------------------------- links -- */

export type CanFn = (resource: string, action: string) => boolean;

export type LinkTarget =
  | { kind: 'anchor'; href: string; section: HealthSectionId; label: string; groupTitle: string }
  | { kind: 'page'; href: string; label: string; page: string; perm: NavPerm | null };

const PAGE_NAMES: Record<string, string> = {
  sources: 'Sources',
  batchjobs: 'Jobs',
  audit: 'Audit log',
  effectiveness: 'Agent effectiveness',
  case_manager: 'Case Manager',
  tuning: 'Auto-tuning',
  baseline: 'Baseline',
  campaigns: 'Campaigns',
  hunts: 'Hunts',
  models: 'Models',
  cost: 'Cost',
};

/** The grant the registry gates a page on (a rail item or a child), or `null` for none. */
export function pagePerm(pageId: string): NavPerm | null {
  for (const node of FEATURES) {
    if (node.id === pageId) return node.perm ?? null;
    for (const child of node.children ?? []) if (child.id === pageId) return child.perm ?? null;
  }
  return null;
}

/** What a check link opens, in words, with the grant that opens it (HEALTH SPEC 4.8.1). */
export function linkTarget(link: HealthLink | string): LinkTarget | null {
  const anchor = /^#\/settings\?s=health&a=health-([a-z]+)$/.exec(link);
  if (anchor) {
    const section = anchor[1] as HealthSectionId;
    if (!SECTION_ORDER.includes(section)) return null;
    return { kind: 'anchor', href: link, section, label: 'View', groupTitle: SECTION_TITLES[section] };
  }
  const settings = /^#\/settings\?s=([a-z_-]+)$/.exec(link);
  if (settings) {
    const meta = SECTION_META_BY_ID[settings[1]];
    if (!meta) return null;
    return {
      kind: 'page',
      href: link,
      page: meta.title,
      label: `Open ${meta.title}`,
      perm: meta.perm ? { resource: meta.perm.resource, action: meta.perm.action } : null,
    };
  }
  const page = /^#\/([a-z_]+)$/.exec(link);
  if (page && PAGE_NAMES[page[1]]) {
    return {
      kind: 'page',
      href: link,
      page: PAGE_NAMES[page[1]],
      label: `Open ${PAGE_NAMES[page[1]]}`,
      perm: pagePerm(page[1]),
    };
  }
  return null;
}

/**
 * The link a check shows to this viewer: its own target when the viewer may open it, else
 * the anchor of its Health group (HEALTH SPEC 4.8.1). A withheld check of a hidden section
 * (the audit trail) has no group to scroll to, so it shows no link.
 */
export function viewerLink(
  check: Pick<HealthCheck, 'link' | 'section'>,
  can: CanFn,
  hiddenSections: ReadonlySet<HealthSectionId>,
): LinkTarget | null {
  const own = check.link ? linkTarget(check.link) : null;
  if (own && (own.kind === 'anchor' ? !hiddenSections.has(own.section) : !own.perm || can(own.perm.resource, own.perm.action))) {
    return own;
  }
  if (hiddenSections.has(check.section)) return null;
  return linkTarget(`#/settings?s=health&a=${groupId(check.section)}`);
}

/** The page name a withheld check's detail names ("Open Sources for the detail."), if the viewer may open it. */
export function openablePage(link: HealthLink | null, can: CanFn): string | null {
  if (!link) return null;
  const target = linkTarget(link);
  if (!target || target.kind !== 'page') return null;
  if (target.perm && !can(target.perm.resource, target.perm.action)) return null;
  return target.page;
}

/* ------------------------------------------------------------------- checks -- */

/** The problems (unhealthy, then degraded) and the notes, in the server's order. */
export function splitChecks(checks: readonly HealthCheck[]): { problems: HealthCheck[]; notes: HealthCheck[] } {
  const problems: HealthCheck[] = [];
  const notes: HealthCheck[] = [];
  for (const check of checks) (check.severity === 'note' ? notes : problems).push(check);
  return { problems, notes };
}

/** The first problem of a section in catalogue order (the server sends them in that order). */
export function firstProblem(health: RuntimeHealth, section: HealthSectionId): HealthCheck | null {
  return health.summary.checks.find((c) => c.section === section && c.severity !== 'note') ?? null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/* --------------------------------------------------------- the strip's lines -- */

/** A problem's short figure for its strip tile (HEALTH SPEC 6.4), or `null` for the generic line. */
function problemLine(check: HealthCheck, health: RuntimeHealth, sinceText: (iso: string) => string): string {
  const a = check.args ?? {};
  const id: HealthCheckId = check.id;
  switch (id) {
    case 'memory_critical':
    case 'memory_high':
      return `Memory ${formatPercent(health.application.memory.used_fraction)} of its limit`;
    case 'loop_stalled':
    case 'loop_lagging':
      return `Loop delay ${formatMs(num(a.p99_ms))}`;
    case 'api_errors_high':
      return `${formatShare(health.application.api.server_error_fraction)} server errors`;
    case 'disk_critical':
    case 'disk_low':
      return `Disk ${formatShare(health.application.data_volume?.free_fraction ?? null)} free`;
    case 'files_high':
      return 'Open files near the limit';
    case 'store_unreachable':
      return health.store.last_ok_at ? `Not answering since ${sinceText(health.store.last_ok_at)}` : 'Not answering';
    case 'schema_migration_failed':
      return 'Database upgrade failed';
    case 'store_slow':
      return `${health.store.slow_probes} of ${health.store.probes} answers slow`;
    case 'store_in_memory':
      return 'Kept in memory';
    case 'collection_stopped':
      return 'Collection stopped';
    case 'sources_failing':
      return `${health.sources.failing} of ${health.sources.enabled} failing`;
    case 'sources_silent':
      return `${health.sources.silent} quiet`;
    case 'receivers_retrying':
      return plural(health.sources.retrying, 'receiver restarting', 'receivers restarting');
    case 'ai_not_ready':
      return 'No usable key';
    case 'provider_unauthenticated':
      return 'A key is rejected';
    case 'provider_quota':
      return 'A quota is used up';
    case 'provider_unavailable':
      return 'A provider is not answering';
    case 'model_errors_high':
      return 'Most calls failing';
    case 'knowledge_empty':
      return 'Knowledge corpus empty';
    case 'knowledge_refused':
      return 'Knowledge rebuild refused';
    case 'budget_reached':
      return check.withheld ? 'Needs attention' : 'Budget spent';
    case 'worker_failing':
      return check.withheld ? 'A worker needs attention' : `${workerLabel(typeof a.worker === 'string' ? a.worker : '')} failing`;
    case 'notifications_failing':
      return 'Notifications failing';
    case 'jobs_unreadable':
      return 'Jobs unreadable';
    case 'live_updates_full':
      return 'At capacity';
    case 'cache_unreachable':
      return 'Not answering';
    case 'audit_failing':
      return 'Writes failing';
    default:
      return 'Needs attention';
  }
}

/** The one context line of a section's strip tile (HEALTH SPEC 6.4). */
export function tileContext(
  health: RuntimeHealth,
  section: HealthSectionId,
  sinceText: (iso: string) => string,
): string {
  const state = sectionState(health, section);
  if (state === 'hidden') return 'Not shown to your role';
  const problem = state === 'failed' || state === 'attention' ? firstProblem(health, section) : null;
  if (problem) return problemLine(problem, health, sinceText);
  if (state === 'not_measured') return section === 'store' ? 'No answer yet' : 'Some figures not measured';
  switch (section) {
    case 'application':
      return `Up ${formatDuration(health.application.uptime_seconds)}`;
    case 'store': {
      const backend = health.store.persistent ? BACKEND_WORDS[health.store.backend] : 'In memory';
      const p95 = health.store.latency_p95_ms_5m ?? health.store.latency_ms;
      return p95 === null ? backend : `${backend}, p95 ${formatMs(p95)}`;
    }
    case 'sources': {
      const s = health.sources;
      if (s.total === 0) return 'No sources yet';
      if (health.demo_active) return `Demo, ${plural(s.total, 'source', 'sources')}`;
      const collecting = Math.max(0, s.enabled - s.failing - s.silent - s.retrying);
      return `${collecting} of ${s.enabled} collecting`;
    }
    case 'ai': {
      const c = health.ai.calls;
      if (c.calls === 0) return 'No model calls this hour';
      return `${plural(c.calls, 'call', 'calls')}, ${c.errors} failed`;
    }
    case 'background': {
      if (!health.application.background_started) return 'Background work off';
      const workers = health.background.workers;
      if (workers) return `${plural(workers.filter((w) => w.state === 'running').length, 'worker', 'workers')} running`;
      return `${plural(health.background.jobs.running, 'job', 'jobs')} running`;
    }
    case 'realtime': {
      const r = health.realtime;
      if (!r.enabled) return 'Off';
      return `${plural(r.subscribers, 'browser', 'browsers')} connected`;
    }
    case 'caches': {
      const c = health.caches.cache;
      if (!c.configured) return 'Memory only';
      if (c.reads_15m === 0 || c.hit_rate === null) return 'No reads yet';
      return `Hit rate ${formatPercent(c.hit_rate)}`;
    }
    case 'audit': {
      const a = health.audit;
      if (!a) return 'Not shown to your role';
      return `${plural(a.writes_15m, 'row', 'rows')} in 15 min`;
    }
    default:
      return '';
  }
}

/* ------------------------------------------------------------------ workers -- */

/** "Daily at 06:00 Europe/London" (HEALTH-D25), else the cadence's word. */
export function scheduleWords(worker: Pick<WorkerRow, 'cadence' | 'local_time' | 'zone'>): string {
  const word = CADENCE_WORDS[worker.cadence] ?? CADENCE_WORDS.other;
  const time = worker.local_time ?? null;
  const zone = worker.zone ?? null;
  if (worker.cadence === 'daily' && time) return `${word} at ${time}${zone ? ` ${zone}` : ''}`;
  return word;
}
