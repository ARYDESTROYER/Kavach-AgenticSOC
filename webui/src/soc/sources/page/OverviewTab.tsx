/**
 * Round 19 SRC (sources SPEC 5.2 Overview, 5.6, 5.7): what a source is doing. One KPI strip,
 * then Volume (per hour or per day in the viewer's zone, with the usual band), Polls, Cases,
 * the Receiver (push) and the Last test. Every figure has an Explain; a part that could not
 * load says so and the rest stay. Server strings and the poll error are plain text (#9).
 *
 * Round 21 (SRC-D15, SPEC 6.6): the Status panel became "About this source", the one home of
 * the source's facts (status, connector, the preset it started from, how it ingests, primary,
 * role, last test, events held until their time and a read position ahead of now), followed
 * by the findings, the key callout and "Show the error" as before. Chart labels print the day
 * and the time without the zone, and each chart's note names the zone once.
 */
import * as React from 'react';
import { AlertTriangle, KeyRound } from 'lucide-react';

import { ExplainTrigger } from '@/design-system/explain';
import { Panel } from '@/design-system/panel';
import { StatusDot } from '@/design-system/status-dot';
import type { ConnectorManifest, SourceHealthRow, SourceInstance } from '@/lib/types';
import type { SourceInsights } from '@/lib/types-sources';
import { startOfDay } from '@/lib/time';
import { useTimeFormat } from '@/soc/appearance';
import { BarList } from '@/soc/components/BarList';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { KpiStrip } from '@/soc/components/KpiStrip';
import { KpiTile } from '@/soc/components/KpiTile';
import { SegmentedControl } from '@/soc/components/SegmentedControl';
import { Button } from '@/ui/button';
import { SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';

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
import { deriveFeeds } from '../draft';
import { SENDER_HEADING, SenderStepsBody } from '../add/PresetSetup';
import { pushRole } from '../sections/PushRoleSection';
import { storedPresetId } from '../presets';
import {
  aheadText,
  cursorAhead,
  heldBackSentence,
  heldBackTotal,
  lastEventMillis,
  readLastTest,
  readSourceStatus,
} from '../status';
import { Bars, type BarItem } from './Bars';
import { LoadingState } from '@/design-system/loading';

export interface OverviewTabProps {
  source: SourceInstance;
  health?: SourceHealthRow;
  insights: SourceInsights | null;
  insightsError: boolean;
  loading: boolean;
  push: boolean;
  canReadCases: boolean;
  onRetry: () => void;
  onOpenTab: (tab: 'test' | 'configuration' | 'feeds') => void;
  /** Round 21: the source's connector (its name, and the preset the source started from). */
  manifest?: ConnectorManifest | null;
  /** The connector's name when its manifest is not loaded. */
  typeLabel?: string;
  /** The viewer may change the source (`sources:manage`): only then does a fact link to Configuration's controls. */
  canManage?: boolean;
}

/** A chart bucket's label: the day and the time, no zone (the chart's note names it once). */
export function chartLabel(t: ReturnType<typeof useTimeFormat>, at: number | string): string {
  return `${t.day(at, { year: 'auto' })}, ${t.clock(at, { seconds: false })}`;
}

/** The role facts of a source: from `config.role` for a push source, from its feeds for a pull one. */
export function roleWords(source: SourceInstance, push: boolean): string | null {
  const cfg = (source.config as Record<string, unknown> | undefined) ?? {};
  if (push) {
    const role = pushRole({ config: cfg });
    return role === 'alerts' ? 'Alerts' : role === 'events' ? 'Events' : role === 'ignore' ? 'Ignored' : null;
  }
  const feeds = deriveFeeds(cfg).filter((f) => f.enabled && f.pattern.trim());
  if (!feeds.length || feeds.some((f) => f.role == null)) return null;
  const words = Array.from(new Set(feeds.map((f) => (f.role === 'alerts' ? 'alerts' : f.role === 'events' ? 'events' : 'ignored'))));
  // Sentence case: "Alerts and events".
  const text = words.join(' and ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Fact({ term, children, testId }: { term: string; children: React.ReactNode; testId?: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 break-words text-foreground" data-testid={testId}>
        {children}
      </dd>
    </>
  );
}

function LinkButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant="link" className="h-auto p-0 align-baseline" onClick={onClick}>
      {children}
    </Button>
  );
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
      label: chartLabel(t, b.start),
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
                Times in {t.label()}.{' '}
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
    return { key: String(i), label: chartLabel(t, at), value: h.success + h.partial + h.failure, failed: h.failure + h.partial };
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
          <Bars
            caption="Polls per hour"
            valueLabel="Polls"
            items={items}
            height={64}
            axisStart="24 hours ago"
            axisEnd="Now"
            note={`Times in ${t.label()}. Failed and partial polls are drawn in red at the top of each hour.`}
          />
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
              // Cases are counted per day in the SLA zone, not the viewer's zone, so the caption says which.
              note={c.zone ? `Days in ${c.zone}, the SLA zone.` : 'Days in the SLA zone.'}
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

export function OverviewTab({
  source,
  health,
  insights,
  insightsError,
  loading,
  push,
  canReadCases,
  onRetry,
  onOpenTab,
  manifest,
  typeLabel,
  canManage = true,
}: OverviewTabProps) {
  const t = useTimeFormat();
  const [senderOpen, setSenderOpen] = React.useState(false);
  const senderTitleRef = React.useRef<HTMLHeadingElement>(null);
  const presetId = storedPresetId(source);
  // SRC-D2: a preset of another base type is ignored.
  const preset = presetId ? manifest?.presets?.find((p) => p.id === presetId && p.base_type === source.source_type) ?? null : null;
  const role = roleWords(source, push);
  const heldBack = heldBackTotal(insights?.feeds);
  const ahead = cursorAhead(insights?.feeds);
  const interval = (insights?.feeds ?? [])
    .filter((f) => f.enabled && f.interval_s)
    .reduce<number | null>((min, f) => (min == null ? (f.interval_s as number) : Math.min(min, f.interval_s as number)), null);
  const ingests = push
    ? 'Receives events'
    : interval === 1
      ? 'Pulls every second'
      : interval
        ? `Pulls every ${interval.toLocaleString('en-GB')} seconds`
        : source.demo
          ? 'Pulls, but Demo mode never polls it'
          : 'Pulls on a schedule';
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
      {demoPush ? <DemoNotice>This sender is simulated; its events become cases.</DemoNotice> : null}

      <Panel title="About this source" data-testid="source-about">
        <div className="space-y-3">
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
            <Fact term="Status">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <StatusDot tone={status.tone}>{status.word}</StatusDot>
                {status.reason ? <span className="text-muted-foreground">{status.reason}</span> : null}
              </span>
            </Fact>
            <Fact term="Connector">
              {manifest?.display_name || typeLabel || source.source_type}
              {/* A Demo source of a type this backend has no connector for is simulated (SRC2 X2). */}
              {source.demo && !manifest ? ', simulated in Demo mode' : ''}
            </Fact>
            {presetId ? (
              <Fact term="Started from" testId="source-started-from">
                {preset ? (
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span>{preset.name} preset</span>
                    <LinkButton onClick={() => setSenderOpen(true)}>Set up the sender</LinkButton>
                  </span>
                ) : (
                  <span>
                    A preset this version does not include{' '}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{presetId}</code>
                  </span>
                )}
              </Fact>
            ) : null}
            <Fact term="How it ingests">{ingests}</Fact>
            {source.is_primary ? <Fact term="Primary">This is the primary source.</Fact> : null}
            <Fact term="Role" testId="source-role">
              {role ? (
                role
              ) : (
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <StatusDot tone="warning">Not declared</StatusDot>
                  {source.demo ? null : canManage ? (
                    <LinkButton onClick={() => onOpenTab('configuration')}>Choose in Configuration</LinkButton>
                  ) : (
                    <span className="text-muted-foreground">A SOC administrator can choose it.</span>
                  )}
                </span>
              )}
            </Fact>
            <Fact term="Last test">
              {lastTest.kind === 'none' || !lastTest.at
                ? 'Not tested yet'
                : `${lastTest.word}, ${t.relative(lastTest.at)}${lastTest.changed ? ', changed since' : ''}`}
            </Fact>
            {heldBack ? (
              <Fact term="Held until their time" testId="source-held-back">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span>{heldBackSentence(heldBack)}</span>
                  <LinkButton onClick={() => onOpenTab('feeds')}>See feeds</LinkButton>
                </span>
              </Fact>
            ) : null}
            {ahead != null ? (
              <Fact term="Read position" testId="source-read-position">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span>A feed&apos;s read position is {aheadText(ahead)} in the future.</span>
                  <LinkButton onClick={() => onOpenTab('feeds')}>See feeds</LinkButton>
                </span>
              </Fact>
            ) : null}
          </dl>
          {listed.length ? (
            <ul className="space-y-1 border-t border-border pt-3">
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
      {preset ? (
        <SideSheet kind="inspector" open={senderOpen} onOpenChange={setSenderOpen}>
          <SideSheetContent
            className="overflow-y-auto"
            data-testid="sender-sheet"
            // Land on the title, as Browse connectors does, not on Close.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              senderTitleRef.current?.focus();
            }}
          >
            <SheetHeader>
              <SheetTitle ref={senderTitleRef} tabIndex={-1} className="focus-visible:outline-none">
                {SENDER_HEADING}
              </SheetTitle>
              <SheetDescription>The steps of the {preset.name} preset this source started from.</SheetDescription>
            </SheetHeader>
            {/* The body is inset like the header (p-6). */}
            <div className="px-6 pb-6 pt-4" data-testid="sender-sheet-body">
              <SenderStepsBody preset={preset} />
            </div>
          </SideSheetContent>
        </SideSheet>
      ) : null}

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
          {/* About the height the volume, polls and cases panels take, so what follows does not move. */}
          <LoadingState layout="panel" label="Loading insights" className="h-96 xl:h-72" />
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
