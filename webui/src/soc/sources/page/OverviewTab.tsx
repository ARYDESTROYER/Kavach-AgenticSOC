/**
 * Round 19 SRC (sources SPEC 5.2 Overview, 5.6, 5.7): what a source is doing. A Status
 * panel (the word, its reason, every finding, the key callout, "Show the error" with the
 * redacted poll error as plain text), one KPI strip, then Volume (per hour or per day in
 * the viewer's zone, with the usual band), Polls, Cases, the Receiver (push) and the Last
 * test. Every figure has an Explain; a part that could not load says so and the rest stay.
 * Server strings and the poll error are plain text (#9).
 */
import * as React from 'react';
import { AlertTriangle, KeyRound } from 'lucide-react';

import { ExplainTrigger } from '@/design-system/explain';
import { Panel } from '@/design-system/panel';
import { StatusDot } from '@/design-system/status-dot';
import type { SourceHealthRow, SourceInstance } from '@/lib/types';
import type { SourceInsights } from '@/lib/types-sources';
import { startOfDay } from '@/lib/time';
import { useTimeFormat } from '@/soc/appearance';
import { BarList } from '@/soc/components/BarList';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { KpiStrip } from '@/soc/components/KpiStrip';
import { KpiTile } from '@/soc/components/KpiTile';
import { SegmentedControl } from '@/soc/components/SegmentedControl';
import { Button } from '@/ui/button';

import { verdictLabel } from '@/soc/components/semantic-labels';

import {
  explainCaseVerdicts,
  explainCasesOpened,
  explainCasesPerDay,
  explainDeliveries,
  explainEvents24h,
  explainEventsPerMinute,
  explainLastTest,
  explainNewestEvent,
  explainOpenCases,
  explainPolls,
  explainReportingHosts,
  explainUsualBand,
} from '../explain';
import { readLastTest, readSourceStatus, lastEventMillis } from '../status';
import { Bars, type BarItem } from './Bars';

export interface OverviewTabProps {
  source: SourceInstance;
  health?: SourceHealthRow;
  insights: SourceInsights | null;
  insightsError: boolean;
  loading: boolean;
  push: boolean;
  canReadCases: boolean;
  onRetry: () => void;
  onOpenTab: (tab: 'test' | 'configuration') => void;
}

const fmt = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? 'not known' : Math.round(n).toLocaleString('en-GB'));

function Unavailable({ reason, onRetry }: { reason: string | null | undefined; onRetry: () => void }) {
  if (reason === 'timeout') return <p className="text-sm text-muted-foreground">This figure took too long to compute.</p>;
  if (reason === 'no_permission') return <p className="text-sm text-muted-foreground">Case figures need the View cases permission.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span>Could not load this part. Try again.</span>
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

function VolumePanel({ insights, onRetry }: { insights: SourceInsights; onRetry: () => void }) {
  const t = useTimeFormat();
  const [span, setSpan] = React.useState<'24h' | '7d'>('24h');
  const v = insights.volume;
  const held = v.unit === 'held';
  const title = held ? 'Events held in this source (Demo)' : 'Ingested events';
  if (!v.available) {
    return (
      <Panel title={title}>
        <Unavailable reason={v.reason} onRetry={onRetry} />
      </Panel>
    );
  }
  const buckets = v.buckets ?? [];
  const last24 = buckets.slice(-24);
  const total7 = v.total_7d ?? buckets.reduce((a, b) => a + b.count, 0);
  const split = v.role_split?.available === true;
  let items: BarItem[];
  if (span === '24h') {
    items = last24.map((b) => ({
      key: b.start,
      label: t.dayTime(b.start),
      value: b.count,
      band: b.usual_low != null && b.usual_high != null ? [b.usual_low, b.usual_high] : null,
      stack: split && b.alerts != null && b.events != null ? { alerts: b.alerts, events: b.events } : null,
    }));
  } else {
    const days = new Map<number, { value: number; alerts: number; events: number; known: boolean }>();
    for (const b of buckets) {
      const day = startOfDay(b.start, t.zone);
      const d = days.get(day) ?? { value: 0, alerts: 0, events: 0, known: true };
      d.value += b.count;
      if (b.alerts != null && b.events != null) {
        d.alerts += b.alerts;
        d.events += b.events;
      } else d.known = false;
      days.set(day, d);
    }
    items = Array.from(days.entries())
      .sort((a, b) => a[0] - b[0])
      .slice(-8)
      .map(([day, d]) => ({
        key: String(day),
        label: t.day(day, { year: 'auto' }),
        value: d.value,
        stack: split && d.known ? { alerts: d.alerts, events: d.events } : null,
      }));
  }
  const band = last24.find((b) => b.usual_low != null);
  const empty = buckets.every((b) => b.count === 0);
  return (
    <Panel
      title={title}
      actions={
        <SegmentedControl<'24h' | '7d'>
          aria-label="Volume period"
          size="sm"
          value={span}
          onValueChange={setSpan}
          options={[
            { value: '24h', label: '24 hours' },
            { value: '7d', label: '7 days' },
          ]}
        />
      }
    >
      <div className="space-y-2">
        <p className="text-sm text-foreground">
          <ExplainTrigger explanation={explainEvents24h(span === '24h' ? v.total_24h ?? null : total7, held)}>
            <span className="tabular-nums">
              {fmt(span === '24h' ? v.total_24h : total7)} {held ? 'held' : 'ingested'} in {span === '24h' ? 'the last 24 hours' : '7 days'}
            </span>
          </ExplainTrigger>
        </p>
        {empty ? (
          <p className="text-sm text-muted-foreground">No events ingested yet.</p>
        ) : (
          <Bars
            caption={`${title} per ${span === '24h' ? 'hour' : 'day'}`}
            valueLabel="Events"
            items={items}
            axisStart={items[0]?.label}
            axisEnd={items[items.length - 1]?.label}
            note={
              <>
                Times in {t.name()}.{' '}
                {span === '24h' ? (
                  band ? (
                    <ExplainTrigger explanation={explainUsualBand(band.usual_low, band.usual_mid, band.usual_high)}>
                      <span>The shaded band is the usual range for each hour.</span>
                    </ExplainTrigger>
                  ) : (v.history_days ?? 0) >= 4 ? (
                    // Enough days, but not at these hours (the band compares the same hour).
                    'No usual range for these hours yet: fewer than 4 of the previous 7 days had events at the same hour.'
                  ) : (
                    `Not enough history for a usual range yet (${Math.min(v.history_days ?? 0, 4)} of 4 days).`
                  )
                ) : null}{' '}
                {split ? '' : 'Alerts and events are counted together for this period.'}
              </>
            }
          />
        )}
      </div>
    </Panel>
  );
}

function PollsPanel({ insights, onRetry }: { insights: SourceInsights; onRetry: () => void }) {
  const t = useTimeFormat();
  const p = insights.polls;
  if (!p.available) {
    return (
      <Panel title="Polls, last 24 hours">
        {p.reason === 'demo_never_polled' ? (
          <p className="text-sm text-muted-foreground">Demo mode never polls this source.</p>
        ) : (
          <Unavailable reason={p.reason} onRetry={onRetry} />
        )}
      </Panel>
    );
  }
  const success = p.success ?? 0;
  const partial = p.partial ?? 0;
  const failure = p.failure ?? 0;
  const hourly = p.hourly ?? [];
  const now = Date.now();
  const items: BarItem[] = hourly.map((h, i) => {
    const at = now - (hourly.length - 1 - i) * 3600_000;
    return { key: String(i), label: t.dayTime(at), value: h.success + h.partial + h.failure, failed: h.failure + h.partial };
  });
  return (
    <Panel title="Polls, last 24 hours">
      <div className="space-y-2">
        <ExplainTrigger explanation={explainPolls(success, partial, failure, Boolean(p.at_least))}>
          <span className="text-sm tabular-nums text-foreground">
            {p.at_least ? 'At least ' : ''}
            {fmt(success)} succeeded, {fmt(partial)} partial, {fmt(failure)} failed
          </span>
        </ExplainTrigger>
        {success + partial + failure === 0 ? (
          <p className="text-sm text-muted-foreground">No polls in the last 24 hours.</p>
        ) : (
          <Bars caption="Polls per hour" valueLabel="Polls" items={items} height={64} axisStart="24 hours ago" axisEnd="Now" note="Failed and partial polls are drawn in red at the top of each hour." />
        )}
        {p.last_failure ? (
          <p className="text-xs text-muted-foreground">
            Last failure {p.last_failure_at ? t.dayTime(p.last_failure_at) : ''}: <span className="break-words text-foreground">{p.last_failure}</span>
          </p>
        ) : null}
      </div>
    </Panel>
  );
}

function CasesPanel({ insights, onRetry }: { insights: SourceInsights; onRetry: () => void }) {
  const c = insights.cases;
  if (!c.available) {
    return (
      <Panel title="Cases from this source, 7 days">
        <Unavailable reason={c.reason} onRetry={onRetry} />
      </Panel>
    );
  }
  const perDay = c.per_day ?? [];
  // The shared verdict words in sentence case (SRC-X11), never the raw enum.
  const verdicts = Object.entries(c.by_verdict ?? {}).map(([label, value]) => ({
    label: verdictLabel(label === 'None' || label === 'null' ? null : label),
    value: Number(value) || 0,
  }));
  const none = (c.opened_7d ?? 0) === 0;
  return (
    <Panel title="Cases from this source, 7 days">
      {none ? (
        <p className="text-sm text-muted-foreground">No cases from this source in 7 days.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1">
            <ExplainTrigger explanation={explainCasesPerDay(perDay, c.zone)}>
              <span className="text-xs text-muted-foreground">Opened per day</span>
            </ExplainTrigger>
            <Bars
              caption="Cases opened per day"
              valueLabel="Cases"
              items={perDay.map((d) => ({ key: d.day, label: d.day, value: d.count }))}
              height={72}
              axisStart={perDay[0]?.day}
              axisEnd={perDay[perDay.length - 1]?.day}
              note={`Days in ${c.zone ?? 'the SLA zone'}.`}
            />
          </div>
          <div className="space-y-1">
            <ExplainTrigger explanation={explainCaseVerdicts(verdicts, c.opened_7d ?? null)}>
              <span className="text-xs text-muted-foreground">By AI verdict</span>
            </ExplainTrigger>
            <BarList items={verdicts} format={(v) => v.toLocaleString('en-GB')} emptyLabel="No verdicts yet" />
          </div>
        </div>
      )}
      {c.event_activity_open == null && !none ? (
        <p className="mt-2 text-xs text-muted-foreground">Open cases includes event activity waiting in Case Manager.</p>
      ) : null}
    </Panel>
  );
}

function ReceiverPanel({ insights, health }: { insights: SourceInsights | null; health?: SourceHealthRow }) {
  const t = useTimeFormat();
  const r = insights?.receiver ?? health?.receiver ?? null;
  const STATE: Record<string, string> = {
    not_started: 'Not started',
    running: 'Running',
    listening: 'Listening',
    retrying: 'Retrying',
    stopped: 'Stopped',
    route: 'Receives on the Console address',
  };
  return (
    <Panel title="Receiver">
      {!r ? (
        <p className="text-sm text-muted-foreground">The receiver has not reported yet.</p>
      ) : (
        <dl className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">State</dt>
          <dd className="text-foreground">{STATE[r.state] ?? r.state}</dd>
          {r.bound ? (
            <>
              <dt className="text-muted-foreground">Address</dt>
              <dd className="break-all font-mono text-xs text-foreground">{r.bound}</dd>
            </>
          ) : null}
          {r.since ? (
            <>
              <dt className="text-muted-foreground">Since</dt>
              <dd className="text-foreground">{t.dayTime(r.since)}</dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">Restarts</dt>
          <dd className="tabular-nums text-foreground">{fmt(r.restarts)}</dd>
          <dt className="text-muted-foreground">Refused requests</dt>
          <dd className="text-foreground">
            <ExplainTrigger explanation={explainDeliveries(health?.events_24h ?? null, r.auth_failures)}>
              <span className="tabular-nums">{fmt(r.auth_failures)}</span>
            </ExplainTrigger>
          </dd>
          {r.error ? (
            <>
              <dt className="text-muted-foreground">Error</dt>
              <dd className="break-words text-foreground">{r.error}</dd>
            </>
          ) : null}
        </dl>
      )}
    </Panel>
  );
}

export function OverviewTab({ source, health, insights, insightsError, loading, push, canReadCases, onRetry, onOpenTab }: OverviewTabProps) {
  const t = useTimeFormat();
  const status = readSourceStatus(source, health);
  const findings = health?.findings ?? [];
  const tooPowerful = health?.key_posture?.status === 'too_powerful' || findings.some((f) => f.code === 'key_too_powerful');
  const lastTest = readLastTest(health);
  const newest = lastEventMillis(health);
  const held = health?.volume_unit === 'held' || insights?.volume.unit === 'held';
  const cases = insights?.cases;
  const casesAvailable = canReadCases && cases?.available;
  const openNow = cases?.open_now ?? null;
  const eventWaiting = cases?.event_activity_open ?? null;
  const hostsTest = insights?.last_test;
  // The reason is said once: a finding that only repeats it is not listed again (SRC-X9).
  const listed = findings.filter((f) => f.sentence !== status.reason);
  // A Demo source never polled is the held Elasticsearch copy; the push sources are
  // simulated senders whose events become cases (SRC-X7).
  const demoHeld = Boolean(source.demo) && !push;
  const demoPush = Boolean(source.demo) && push;
  const hostsValue = hostsTest?.hosts_24h != null ? fmt(hostsTest.hosts_24h) : hostsTest ? 'not counted' : 'not tested';
  const hostsContext =
    hostsTest?.hosts_24h != null
      ? hostsTest.hosts_quiet
        ? `${fmt(hostsTest.hosts_quiet)} quiet, as of the last test`
        : 'as of the last test'
      : hostsTest
        ? 'the last test did not count them'
        : 'run a test to count them';

  return (
    <div className="space-y-5" data-testid="source-overview">
      {demoHeld ? <DemoNotice>This source holds a fixed copy of events. Demo mode never polls it into cases.</DemoNotice> : null}
      {demoPush ? <DemoNotice>Demo mode simulates this sender; its events become cases.</DemoNotice> : null}

      <Panel title="Status">
        <div className="space-y-3">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <StatusDot tone={status.tone}>{status.word}</StatusDot>
            {status.reason ? <span className="text-muted-foreground">{status.reason}</span> : null}
          </p>
          {listed.length ? (
            <ul className="space-y-1">
              {listed.map((f) => (
                <li key={`${f.code}-${f.sentence}`} className="flex items-start gap-2 text-sm">
                  <AlertTriangle className={f.level === 'error' ? 'mt-0.5 size-4 shrink-0 text-critical-text' : 'mt-0.5 size-4 shrink-0 text-warning-text'} aria-hidden />
                  <span>
                    <span className="font-medium text-foreground">{f.level === 'error' ? 'Error: ' : 'Warning: '}</span>
                    <span className="text-foreground">{f.sentence}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {tooPowerful ? (
            <div className="flex flex-wrap items-start gap-2 rounded-md border border-critical/30 bg-critical/5 p-3 text-sm" role="note">
              <KeyRound className="mt-0.5 size-4 shrink-0 text-critical-text" aria-hidden />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium text-foreground">Its key has more access than Agentic SOC allows.</p>
                <p className="text-muted-foreground">It keeps polling; replace the key with one that can only read the log indices.</p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => onOpenTab('configuration')}>
                Replace the key
              </Button>
            </div>
          ) : null}
          {health?.last_poll_error ? (
            <details>
              <summary className="cursor-pointer text-sm text-foreground">Show the error</summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-2 font-mono text-xs text-foreground">
                {health.last_poll_error}
              </pre>
            </details>
          ) : null}
        </div>
      </Panel>

      <KpiStrip label="Source figures" density="compact" data-testid="source-kpis">
        <KpiTile
          label="Events in 24 hours"
          value={loading && !health ? '' : fmt(health?.events_24h ?? insights?.volume.total_24h ?? null)}
          context={held ? 'held in the Demo copy' : 'ingested'}
          explain={(n) => <ExplainTrigger explanation={explainEvents24h(health?.events_24h ?? null, held)}>{n}</ExplainTrigger>}
        />
        <KpiTile
          label="Events a minute now"
          value={health?.events_per_min == null ? 'not known' : (Math.round(health.events_per_min * 10) / 10).toLocaleString('en-GB')}
          context={push ? 'recent deliveries' : demoHeld ? 'Demo mode never polls it' : 'recent polls'}
          explain={(n) => <ExplainTrigger explanation={explainEventsPerMinute(health?.events_per_min)}>{n}</ExplainTrigger>}
        />
        <KpiTile
          label="Newest event"
          value={newest ? t.relative(newest) : 'none yet'}
          context={newest ? t.dayTime(newest) : 'nothing read yet'}
          explain={(n) => <ExplainTrigger explanation={explainNewestEvent(newest ? t.eventTime(newest) : 'none yet')}>{n}</ExplainTrigger>}
        />
        {!push ? (
          <KpiTile
            label="Reporting hosts"
            value={hostsValue}
            context={hostsContext}
            explain={(n) => (
              <ExplainTrigger explanation={explainReportingHosts(hostsTest?.hosts_24h ?? null, null, null, false)}>{n}</ExplainTrigger>
            )}
          />
        ) : null}
        <KpiTile
          label="Cases opened, 7 days"
          value={casesAvailable ? fmt(cases?.opened_7d) : 'not shown'}
          context={casesAvailable ? 'from this source' : 'needs View cases'}
          explain={(n) => <ExplainTrigger explanation={explainCasesOpened(cases?.opened_7d ?? null, 'last 7 days')}>{n}</ExplainTrigger>}
        />
        <KpiTile
          label="Open cases"
          value={casesAvailable ? fmt(eventWaiting != null && openNow != null ? openNow - eventWaiting : openNow) : 'not shown'}
          context={casesAvailable ? (eventWaiting ? `${fmt(eventWaiting)} event activity waiting` : 'not closed now') : 'needs View cases'}
          explain={(n) => <ExplainTrigger explanation={explainOpenCases(openNow, eventWaiting)}>{n}</ExplainTrigger>}
        />
      </KpiStrip>

      {insightsError && !insights ? (
        <Panel title="Insights" data-testid="source-insights-unavailable">
          <Unavailable reason={null} onRetry={onRetry} />
        </Panel>
      ) : !insights ? (
        <Panel title="Insights">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Loading insights
          </p>
          {/* About the height the volume, polls and cases panels take, so what follows does not move. */}
          <div className="h-96 xl:h-72" aria-hidden />
        </Panel>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2" data-testid="source-insights">
          <div className="xl:col-span-2">
            <VolumePanel insights={insights} onRetry={onRetry} />
          </div>
          {push ? <ReceiverPanel insights={insights} health={health} /> : <PollsPanel insights={insights} onRetry={onRetry} />}
          <CasesPanel insights={insights} onRetry={onRetry} />
        </div>
      )}

      <Panel title="Last test" actions={<Button type="button" size="sm" variant="outline" onClick={() => onOpenTab('test')}>Open Test</Button>}>
        {lastTest.kind === 'none' ? (
          <p className="text-sm text-muted-foreground">This source has not been tested yet.</p>
        ) : (
          <div className="space-y-1 text-sm">
            <ExplainTrigger explanation={explainLastTest(lastTest.word, (health?.last_test?.counts ?? {}) as Record<string, number>)}>
              <span className="font-medium text-foreground">{lastTest.word}</span>
            </ExplainTrigger>
            <p className="text-muted-foreground">
              {lastTest.at ? `Tested ${t.dayTime(lastTest.at)}` : ''}
              {health?.last_test?.actor ? ` by ${health.last_test.actor}` : ''}
            </p>
            {lastTest.changed ? <p className="text-warning-text">The configuration changed since this test.</p> : null}
          </div>
        )}
      </Panel>
    </div>
  );
}

export default OverviewTab;
