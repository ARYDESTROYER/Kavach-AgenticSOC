/**
 * Round 19 SRC (sources SPEC 5.2): the source page's Feeds, Fields, Events and History
 * tabs. Feeds: one card per feed with its cursor, lag and the last test's lines, "Preview
 * next poll" (C16 for that feed, the query with Copy), and for an un-fed source one card
 * with "Split into feeds". Fields: what the checks run in this page session saw (values are
 * never stored). Events: the newest 25 events of the last 24 hours, each opening the event
 * sheet. History: configuration changes, tests and key checks, then the polls, newest
 * first. Every name and value is plain text (#9).
 */
import * as React from 'react';
import { ArrowUpRight, Eye, Split } from 'lucide-react';

import { listAuditPage } from '@/lib/api-audit';
import type { LogEventRef } from '@/lib/api-log-event';
import { runSourceTestGroup } from '@/lib/api-sources';
import { api } from '@/lib/api';
import type { SourceHealthRow, SourceInstance, SourceLogRow } from '@/lib/types';
import type { AuditRecord } from '@/lib/types-audit';
import type { SourceInsights, SourceTestCheck, SourceTestReport } from '@/lib/types-sources';
import { ExplainTrigger } from '@/design-system/explain';
import { Panel } from '@/design-system/panel';
import { useTimeFormat } from '@/soc/appearance';
import { SeverityWord } from '@/soc/components/SeverityWord';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';

import { explainFeedLag } from '../explain';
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
  if (!insights) return <p className="text-sm text-muted-foreground">Loading feeds</p>;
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

export function EventsTab({ source, health, onOpenLogs }: { source: SourceInstance; health?: SourceHealthRow; onOpenLogs: () => void }) {
  const t = useTimeFormat();
  const [rows, setRows] = React.useState<SourceLogRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<LogEventRef | null>(null);
  const load = React.useCallback(async () => {
    setError(null);
    try {
      const res = await api.sourceLogs(source.id, { limit: 25, from: 'now-24h' });
      setRows(res.logs);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load events.');
    }
  }, [source.id]);
  React.useEffect(() => {
    void load();
  }, [load]);
  const scale = typeof source.severity_scale_max === 'number' ? source.severity_scale_max : 100;
  return (
    <Panel
      title="Newest events, last 24 hours"
      actions={
        health?.can_browse || source.can_browse ? (
          <Button type="button" size="sm" variant="outline" onClick={onOpenLogs}>
            <ArrowUpRight className="size-3.5" aria-hidden />
            Open in Logs
          </Button>
        ) : null
      }
      padding="none"
    >
      {error ? (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
          <span>Could not load events. Try again.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : rows == null ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">Loading events</p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">No events in the last 24 hours.</p>
      ) : (
        <div className="relative max-w-full overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">The newest events of this source</caption>
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  {t.header('Time')}
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Severity
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Rule
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Message
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-border/60 last:border-b-0 hover:bg-muted/40">
                  <td className="whitespace-nowrap px-4 py-1.5 align-top">
                    <button
                      type="button"
                      className="rounded-sm font-mono text-xs text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setOpen({ source_id: source.id, id: row.id, index: row.index ?? null })}
                      aria-label={`View event ${t.eventTime(row.ts)}`}
                    >
                      {t.clock(row.ts, { seconds: true })}
                    </button>
                  </td>
                  <td className="px-2 py-1.5 align-top">
                    <SeverityWord severity={row.severity} scaleMax={scale} />
                  </td>
                  <td className="max-w-[14rem] truncate px-2 py-1.5 align-top text-xs text-foreground">{row.rule ?? ''}</td>
                  <td className="max-w-[28rem] truncate px-2 py-1.5 align-top text-xs text-muted-foreground">{row.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
        <p className="px-4 py-3 text-sm text-muted-foreground">Loading</p>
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
