/**
 * Round 19 SRC (sources SPEC 5.2): the source page's Feeds, Fields, Events and History
 * tabs. Feeds: one card per feed with its cursor, lag and the last test's lines, "Preview
 * next poll" (C16 for that feed, the query with Copy), and for an un-fed source one card
 * with "Split into feeds". Fields: what the checks run in this page session saw (values are
 * never stored). Events: the newest 25 events of the last 24 hours in the one event table,
 * each opening the event sheet. History: configuration changes, tests and key checks, then the polls, newest
 * first. Every name and value is plain text (#9).
 */
import * as React from 'react';
import { ArrowUpRight, Eye, Split } from 'lucide-react';

import { listAuditPage } from '@/lib/api-audit';
import type { LogEventRef } from '@/lib/api-log-event';
import { isDroppedLogsError, logsErrorDetail, searchLogs } from '@/lib/api-logs';
import { runSourceTestGroup } from '@/lib/api-sources';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/errorMessage';
import { conditionText } from '@/lib/query-text';
import type { SourceHealthRow, SourceInstance } from '@/lib/types';
import type { AuditRecord } from '@/lib/types-audit';
import type { LogExploreResult } from '@/lib/types-logs';
import type { SourceInsights, SourceTestCheck, SourceTestReport } from '@/lib/types-sources';
import { LoadingState } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { Panel } from '@/design-system/panel';
import { useTimeFormat } from '@/soc/appearance';
import { useDemo } from '@/soc/demo';
import { EventTable } from '@/soc/components/logs/EventTable';
import type { EventColumnId } from '@/soc/components/logs/event-columns';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';

import { explainFeedLag } from '../explain';
import { aheadText } from '../status';
import { C11View, C12View, C13View, C22View, C23View, RequestBody } from '../test/evidence';
import { StatusGlyph } from '../test/CheckRow';
import type { TestSession } from '../test/TestPanel';
import { SourceEventSheet } from './openEvent';

const ROLE_WORD: Record<string, string> = { alerts: 'Alerts', events: 'Events', ignore: 'Ignore', legacy: 'Not declared' };

function lagText(seconds: number | null | undefined): string {
  if (seconds == null) return 'not polled yet';
  if (seconds < 120) return `${Math.round(seconds)} s behind`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min behind`;
  return `${Math.round(seconds / 3600)} h behind`;
}

/* ------------------------------------------------------------------ Feeds --- */

/**
 * FIX's sentence for one feed's held-back count (FIX SPEC 14.1, the words FIX handed off):
 * "{n} events dated more than a minute ahead are held until their time; the latest is dated
 * {time}." with "At least" when the count overflowed.
 */
export function heldBackFeedSentence(
  held: { count: number; at_least: boolean; latest_at: string | null },
  formatTime: (at: string) => string,
): string {
  const n = held.count.toLocaleString('en-GB');
  // One count decides the noun and the verb together, as the About panel's sentence does.
  const one = held.count === 1;
  const head = `${held.at_least ? 'At least ' : ''}${n} ${one ? 'event' : 'events'} dated more than a minute ahead ${one ? 'is' : 'are'} held until ${one ? 'its' : 'their'} time`;
  return held.latest_at ? `${head}; the latest is dated ${formatTime(held.latest_at)}.` : `${head}.`;
}

export function FeedsTab({
  source,
  insights,
  stored,
  canManage,
  onSplit,
}: {
  source: SourceInstance;
  insights: SourceInsights | null;
  stored: SourceTestReport | null;
  canManage: boolean;
  onSplit: () => void;
}) {
  const t = useTimeFormat();
  const [preview, setPreview] = React.useState<Record<string, { busy: boolean; check: SourceTestCheck | null; error: string | null }>>({});
  const storedLine = (id: string) => stored?.checks.find((c) => c.id === id) ?? null;
  const feeds = insights?.feeds ?? [];
  const runPreview = async (feedId: string) => {
    setPreview((p) => ({ ...p, [feedId]: { busy: true, check: null, error: null } }));
    try {
      const res = await runSourceTestGroup({ group: 'preview', check: 'C16', source_id: source.id, options: { feed_id: feedId } });
      setPreview((p) => ({ ...p, [feedId]: { busy: false, check: res.checks.find((c) => c.id === 'C16') ?? null, error: null } }));
    } catch (e) {
      setPreview((p) => ({ ...p, [feedId]: { busy: false, check: null, error: e instanceof Error ? e.message : 'The preview failed.' } }));
    }
  };
  if (!insights) return <LoadingState layout="inline" label="Loading feeds" />;
  const unfed = feeds.length === 1 && feeds[0].feed_id === '';
  return (
    <ul className="space-y-4" data-testid="source-feeds">
      {feeds.map((f) => {
        const pv = preview[f.feed_id];
        const ev = pv?.check?.evidence as { feeds?: { feed_id: string; body?: unknown; count?: number; at_least?: boolean }[] } | undefined;
        const body = ev?.feeds?.find((x) => x.feed_id === f.feed_id)?.body;
        return (
          <li key={f.feed_id || '__all__'}>
            <Panel
              title={unfed ? 'All data (no feeds configured)' : f.label || f.pattern}
              caption={
                <span className="flex flex-wrap gap-1.5">
                  <Badge size="sm" variant={f.role === 'legacy' ? 'warning' : 'secondary'}>
                    {f.role === 'legacy' ? 'Role not declared' : ROLE_WORD[f.role] ?? f.role}
                  </Badge>
                  {!f.enabled ? (
                    <Badge size="sm" variant="secondary">
                      Turned off
                    </Badge>
                  ) : null}
                </span>
              }
            >
              <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
                <dt className="text-muted-foreground">Pattern</dt>
                <dd className="break-all font-mono text-xs text-foreground">{f.pattern}</dd>
                <dt className="text-muted-foreground">Auto-investigate</dt>
                <dd className="text-foreground">{f.auto_investigate ? 'On' : 'Off'}</dd>
                <dt className="text-muted-foreground">Poll interval</dt>
                <dd className="text-foreground">{f.interval_s ? `Every ${f.interval_s} s` : 'The source interval'}</dd>
                <dt className="text-muted-foreground">Read up to</dt>
                <dd className="text-foreground">
                  {f.cursor_millis ? (
                    <>
                      {t.eventTime(f.cursor_millis)},{' '}
                      <ExplainTrigger explanation={explainFeedLag(lagText(f.lag_seconds))}>
                        <span>{lagText(f.lag_seconds)}</span>
                      </ExplainTrigger>
                    </>
                  ) : (
                    'Not polled yet'
                  )}
                </dd>
                {f.held_back && f.held_back.count > 0 ? (
                  <>
                    <dt className="text-muted-foreground">Held until their time</dt>
                    <dd className="text-foreground" data-testid={`feed-held-${f.feed_id || 'all'}`}>
                      {heldBackFeedSentence(f.held_back, (at) => t.dayTime(at))}{' '}
                      <span className="text-muted-foreground">Counted {t.relative(f.held_back.checked_at)}.</span>
                    </dd>
                  </>
                ) : null}
                {typeof f.cursor_ahead_seconds === 'number' && f.cursor_ahead_seconds > 0 ? (
                  <>
                    <dt className="text-muted-foreground">Read position</dt>
                    <dd className="text-foreground" data-testid={`feed-ahead-${f.feed_id || 'all'}`}>
                      The read position is {aheadText(f.cursor_ahead_seconds)} in the future.
                    </dd>
                  </>
                ) : null}
              </dl>
              {stored ? (
                <ul className="mt-3 space-y-1 border-t border-border pt-3">
                  {(['C6', 'C8', 'C14'] as const).map((id) => {
                    const c = storedLine(id);
                    if (!c) return null;
                    return (
                      <li key={id} className="flex items-start gap-2 text-xs">
                        <StatusGlyph status={c.status} className="mt-0.5 size-3.5" />
                        <span className="text-muted-foreground">
                          <span className="font-medium text-foreground">{c.title}:</span> {c.summary}
                        </span>
                      </li>
                    );
                  })}
                  <li className="text-xs text-muted-foreground">From the last test, {t.dayTime(stored.finished_at)}.</li>
                </ul>
              ) : null}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {canManage && !source.demo ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => void runPreview(f.feed_id)} disabled={pv?.busy}>
                    <Eye className="size-3.5" aria-hidden />
                    Preview next poll
                  </Button>
                ) : null}
                {unfed && canManage && !source.demo ? (
                  <Button type="button" size="sm" variant="outline" onClick={onSplit}>
                    <Split className="size-3.5" aria-hidden />
                    Split into feeds
                  </Button>
                ) : null}
              </div>
              {pv?.check ? (
                <div className="mt-2 space-y-2">
                  <p className="text-sm text-foreground">{pv.check.summary}</p>
                  {body ? <RequestBody body={body} caption="Query" /> : null}
                </div>
              ) : pv?.error ? (
                <p className="mt-2 text-sm text-critical-text">{pv.error}</p>
              ) : null}
            </Panel>
          </li>
        );
      })}
    </ul>
  );
}

/* ----------------------------------------------------------------- Fields --- */

export function FieldsTab({ session, canManage }: { session: TestSession; canManage: boolean }) {
  const { state } = session.controller;
  const c = state.checks;
  const running = state.status === 'running';
  const check = (group: 'indices' | 'data') => {
    if (state.runId) void session.controller.rerunGroups([group]);
    else void session.controller.run([group]);
  };
  const hasAny = Boolean(c.C11 || c.C12 || c.C13 || c.C22 || c.C23);
  const buttons = canManage ? (
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => check('indices')} disabled={running}>
        Check fields
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={() => check('data')} disabled={running}>
        Check data
      </Button>
    </div>
  ) : null;
  if (!hasAny) {
    return (
      <Panel title="Fields">
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {running ? 'Checking' : 'Fields have not been checked in this session.'}
          </p>
          {buttons}
        </div>
      </Panel>
    );
  }
  const section = (title: string, check: SourceTestCheck | undefined, body: React.ReactNode) =>
    check ? (
      <Panel title={title}>
        <div className="space-y-3">
          <p className="flex items-start gap-2 text-sm text-foreground">
            <StatusGlyph status={check.status} className="mt-0.5" />
            {check.summary}
          </p>
          {body}
        </div>
      </Panel>
    ) : null;
  return (
    <div className="space-y-4" data-testid="source-fields">
      {buttons}
      {section('Field types', c.C11, c.C11 ? <C11View ev={c.C11.evidence} /> : null)}
      {section('Entity search coverage', c.C12, c.C12 ? <C12View ev={c.C12.evidence} /> : null)}
      {section('Mapping coverage', c.C13, c.C13 ? <C13View ev={c.C13.evidence} /> : null)}
      {section('Datasets', c.C23, c.C23 ? <C23View ev={c.C23.evidence} /> : null)}
      {section('Reporting hosts', c.C22, c.C22 ? <C22View ev={c.C22.evidence} /> : null)}
      <p className="text-xs text-muted-foreground">Field names and values are shown only for checks run on this page; they are never stored.</p>
    </div>
  );
}

/* ----------------------------------------------------------------- Events --- */

/** How many events the Events tab reads (the newest of the last 24 hours). */
export const SOURCE_EVENTS_ROWS = 25;
const SOURCE_EVENT_COLUMNS: readonly EventColumnId[] = ['time', 'level', 'rule', 'message'];

type EventsRead =
  | { state: 'loading'; previous: LogExploreResult | null }
  | { state: 'ready'; result: LogExploreResult }
  | { state: 'error'; message: string }
  | { state: 'unlisted' };

/** What the tab says when the source cannot list its events (nothing to try again). */
export const SOURCE_EVENTS_UNLISTED = 'This source cannot list its events.';

/**
 * What the tab says for a real source while Demo mode is on (Round 19 leftover L10): the
 * explorer then reads only the Demo sources, so this source is not listed here.
 */
export const SOURCE_EVENTS_DEMO_ONLY =
  "Demo mode is on, and the Demo view reads only the Demo sources, so this source's events are not listed here.";

/**
 * The explorer could not search this source at all: it names no searchable source
 * (`400 logs_query_invalid` with `unknown_source`, for a connector without `browse` or one
 * the explorer does not read here) or no source can be searched (`503 logs_no_sources`).
 * Trying again cannot change either answer.
 */
function cannotListEvents(error: unknown): boolean {
  const detail = logsErrorDetail(error);
  if (!detail) return false;
  if (detail.code === 'logs_no_sources') return true;
  if (detail.code !== 'logs_query_invalid' || !Array.isArray(detail.issues)) return false;
  return detail.issues.some((issue: unknown) => Boolean(issue) && (issue as { code?: unknown }).code === 'unknown_source');
}

/**
 * The newest events of the last 24 hours, read through the Logs explorer's search with
 * `@source:"<id>"` (so a turned-off source is still read, a push source reads its ring, and
 * the read is audited as `logs.searched`) and drawn by the one `EventTable`, so an event reads
 * here as it does in Logs (a module that logged an event is never shown as its rule). A
 * source the explorer cannot search (no `browse` capability) is not read: the tab says it
 * cannot list its events, with nothing to try again.
 */
export function EventsTab({
  source,
  health,
  onOpenLogs,
  search = searchLogs,
}: {
  source: SourceInstance;
  health?: SourceHealthRow;
  onOpenLogs: () => void;
  /** Injectable for tests. */
  search?: typeof searchLogs;
}) {
  const name = source.display_name || source.id;
  const { active: demoActive } = useDemo();
  const query = conditionText('@source', source.id) ?? '';
  // The server-authoritative `can_browse`: a connector without the `browse` capability is
  // never read, so the tab says so instead of showing an error it cannot recover from.
  const listable = source.can_browse !== false || Boolean(health?.can_browse);
  const [read, setRead] = React.useState<EventsRead>(listable ? { state: 'loading', previous: null } : { state: 'unlisted' });
  const [reload, setReload] = React.useState(0);
  const [open, setOpen] = React.useState<LogEventRef | null>(null);
  React.useEffect(() => {
    if (!listable) {
      setRead({ state: 'unlisted' });
      return undefined;
    }
    const controller = new AbortController();
    setRead((prev) => ({ state: 'loading', previous: prev.state === 'ready' ? prev.result : null }));
    const now = Date.now();
    search(
      {
        q: query,
        from: new Date(now - 86_400_000).toISOString(),
        to: new Date(now).toISOString(),
        now_ms: now,
        lane: 'browse',
        sort: 'desc',
        size: SOURCE_EVENTS_ROWS,
      },
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) setRead({ state: 'ready', result });
      })
      .catch((error: unknown) => {
        if (isDroppedLogsError(error, controller.signal)) return;
        if (cannotListEvents(error)) {
          setRead({ state: 'unlisted' });
          return;
        }
        setRead({ state: 'error', message: errorMessage(error, 'The events could not be loaded.') });
      });
    return () => controller.abort();
  }, [query, reload, search, listable]);
  const result = read.state === 'ready' ? read.result : read.state === 'loading' ? read.previous : null;
  const rows = result?.rows ?? [];
  const status = result?.sources?.find((s) => s.source_id === source.id);
  const scale = status?.scale_max ?? (typeof source.severity_scale_max === 'number' ? source.severity_scale_max : 100);
  return (
    <Panel
      title="Newest events, last 24 hours"
      actions={
        // Open in Logs leads to the same refusal while the tab cannot list the events.
        read.state !== 'unlisted' && (health?.can_browse || source.can_browse) ? (
          <Button type="button" size="sm" variant="outline" onClick={onOpenLogs}>
            <ArrowUpRight className="size-3.5" aria-hidden />
            Open in Logs
          </Button>
        ) : null
      }
      padding="none"
      data-testid="source-events"
    >
      {read.state === 'unlisted' ? (
        <p className="px-4 py-3 text-sm text-muted-foreground" data-testid="source-events-unlisted">
          {/* The Demo sentence only for a source that could list its events outside Demo
              mode; one without the browse capability keeps its own, permanent reason. */}
          {demoActive && !source.demo && listable ? SOURCE_EVENTS_DEMO_ONLY : SOURCE_EVENTS_UNLISTED}
        </p>
      ) : null}
      {source.enabled === false && read.state !== 'unlisted' ? (
        <p className="px-4 pt-3 text-sm text-muted-foreground" data-testid="source-events-off">
          This source is turned off, so nothing new arrives from it. These are the events it still holds.
        </p>
      ) : null}
      {status?.total ? (
        <p className="px-4 pt-3 text-xs tabular-nums text-muted-foreground" data-testid="source-events-count">
          {`${rows.length.toLocaleString('en-US')} of ${status.total.relation === 'gte' ? 'at least ' : ''}${(status.total.count ?? 0).toLocaleString('en-US')} events`}
          {status.mode === 'ring' ? ', held in memory' : ''}
        </p>
      ) : null}
      {status && (status.error || status.ok === false) ? (
        <p className="px-4 pt-3 text-sm text-muted-foreground" role="status">
          {status.error === 'timeout' ? 'The source did not answer in time.' : 'The source could not be read.'}
        </p>
      ) : null}
      {read.state === 'error' ? (
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
          <p role="alert" className="text-critical-text">
            {read.message}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : null}
      {read.state === 'loading' && !result ? <LoadingState label="Loading the events" layout="table" shape="rows" shapeRows={6} /> : null}
      {result ? (
        <div className={cn('p-3', read.state === 'loading' && 'opacity-60')} aria-busy={read.state === 'loading'}>
          <EventTable
            rows={rows}
            columns={SOURCE_EVENT_COLUMNS}
            caption={`The newest events of ${name}`}
            scaleMaxBySource={{ [source.id]: scale }}
            emptyText="No events in the last 24 hours."
            ruleOrigin={name}
            onOpenEvent={(row) => setOpen({ source_id: row.source_id, id: row.id, index: row.index ?? null })}
            data-testid="source-events-table"
          />
        </div>
      ) : null}
      <SourceEventSheet eventRef={open} onOpenChange={(o) => !o && setOpen(null)} />
    </Panel>
  );
}

/* ---------------------------------------------------------------- History --- */

function useAuditRows(query: Record<string, string>, enabled: boolean) {
  const [rows, setRows] = React.useState<AuditRecord[] | null>(null);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [error, setError] = React.useState(false);
  const key = JSON.stringify(query);
  const load = React.useCallback(
    async (next?: string | null) => {
      if (!enabled) return;
      setError(false);
      try {
        const page = await listAuditPage({ ...JSON.parse(key), scope: 'all', limit: 50, ...(next ? { cursor: next } : {}) });
        setRows((prev) => (next && prev ? [...prev, ...page.records] : page.records));
        setCursor(page.next_cursor);
      } catch {
        setError(true);
      }
    },
    [key, enabled],
  );
  React.useEffect(() => {
    void load(null);
  }, [load]);
  return { rows, cursor, error, load };
}

function AuditList({ title, data, empty }: { title: string; data: ReturnType<typeof useAuditRows>; empty: string }) {
  const t = useTimeFormat();
  return (
    <Panel title={title} padding="none">
      {data.error ? (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
          <span>Could not load the history. Try again.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void data.load(null)}>
            Try again
          </Button>
        </div>
      ) : data.rows == null ? (
        <LoadingState layout="inline" label="Loading the history" className="px-4 py-3" />
      ) : data.rows.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ol className="divide-y divide-border/70">
          {data.rows.map((r) => (
            <li key={r.record_id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2 text-sm">
              <span className="w-44 shrink-0 text-xs tabular-nums text-muted-foreground">{t.dayTime(r.ts)}</span>
              <span className="min-w-0 flex-1 break-words text-foreground">{r.result_summary || r.action || r.action_type}</span>
              <span className="text-xs text-muted-foreground">
                {r.actor}
                {r.outcome && r.outcome !== 'success' ? `, ${r.outcome}` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
      {data.cursor ? (
        <div className="border-t border-border px-4 py-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => void data.load(data.cursor)}>
            Load more
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

export function HistoryTab({ source, canAudit, insights }: { source: SourceInstance; canAudit: boolean; insights: SourceInsights | null }) {
  const changes = useAuditRows({ target: source.id }, canAudit);
  const polls = useAuditRows({ action: 'poll', source_id: source.id }, canAudit);
  const p = insights?.polls;
  return (
    <div className="space-y-4" data-testid="source-history">
      {p?.available && source.ingest_mode === 'pull' ? (
        <p className="text-sm text-muted-foreground">
          Last 24 hours: {p.success ?? 0} {p.success === 1 ? 'poll' : 'polls'} succeeded, {p.partial ?? 0} partial, {p.failure ?? 0} failed.
        </p>
      ) : null}
      {!canAudit ? (
        <p className="text-sm text-muted-foreground">History needs the View audit log permission.</p>
      ) : (
        <>
          <AuditList title="Changes and tests" data={changes} empty="No changes or tests recorded yet." />
          {source.ingest_mode === 'pull' ? <AuditList title="Polls" data={polls} empty="No polls recorded yet." /> : null}
        </>
      )}
    </div>
  );
}
