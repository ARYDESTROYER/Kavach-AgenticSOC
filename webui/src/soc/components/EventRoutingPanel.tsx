/**
 * Metrics, Operational: the Event routing panel (Round 19 EVR, SPEC 5.7).
 *
 * How clusters from feeds declared as Events were routed, per UTC day of the window, from
 * the noise counters' routing counts (`GET /api/metrics/noise-reduction`, `routing_by_day`,
 * read by the lazy wrapper):
 * a stacked bar of event clusters sent to an investigation, by the signal that sent each
 * (its highest-ranked one), then a line of new Event activity on its own scale below it (the
 * two share the day axis and the tooltip; one scale would flatten the bars, since most event
 * clusters become activity), and the clusters the events share or the per-poll cap held. Every count is one per routing decision, never one per
 * re-evaluation. Each figure has an Explain.
 *
 * Lazy (loaded through `EventRoutingPanel.lazy.tsx` by the Metrics page); the chart reuses
 * the Console's Recharts kit and the categorical ramp. Every value is an aggregate count
 * (#7) rendered as text or a shape.
 */
import * as React from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { fmtNumber } from '@/lib/format';
import { explainRoutingFigure } from '@/lib/explain/events';
import { formatDay } from '@/lib/time';
import type { EventsRoutingSummary, NoiseRoutingDay } from '@/lib/types';
import { ExplainTrigger } from '@/design-system/explain';
import { Panel } from '@/design-system';
import { useNavigateOptional } from '@/soc/router';
import { Button } from '@/ui/button';
import { categorical, token } from './palette';

/** The signals in their display order, then the routing score (declared feeds in volume mode). */
export const ROUTING_SERIES: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'allowlist', label: 'Allowlisted rule' },
  { key: 'rule', label: 'Detection rule mapped to ATT&CK' },
  { key: 'severity', label: 'High or critical event' },
  { key: 'reputation', label: 'Known bad address' },
  { key: 'anomaly', label: 'Baseline anomaly' },
  { key: 'asset', label: 'Critical asset' },
  { key: 'volume', label: 'Routing score' },
];

const SIGNALS = new Set(['allowlist', 'rule', 'severity', 'reputation', 'anomaly', 'asset']);

export interface RoutingTotals {
  forwarded: number;
  noSignal: number;
  deferredShare: number;
  deferredCap: number;
  days: number;
  since: string | null;
}

function n(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** The window's totals; `forwarded` counts the six signals only (not the routing score). */
export function routingTotals(days: readonly NoiseRoutingDay[]): RoutingTotals {
  let forwarded = 0;
  let noSignal = 0;
  let deferredShare = 0;
  let deferredCap = 0;
  let since: string | null = null;
  for (const day of days) {
    let dayTotal = 0;
    for (const [signal, count] of Object.entries(day.by_signal ?? {})) {
      if (SIGNALS.has(signal)) forwarded += n(count);
      dayTotal += n(count);
    }
    noSignal += n(day.no_signal);
    deferredShare += n(day.deferred_share);
    deferredCap += n(day.deferred_cap);
    dayTotal += n(day.no_signal) + n(day.deferred_share) + n(day.deferred_cap);
    if (since === null && dayTotal > 0) since = day.day;
  }
  return { forwarded, noSignal, deferredShare, deferredCap, days: days.length, since };
}

/** One chart row per day: a value per series, and the new Event activity. */
export function routingRows(days: readonly NoiseRoutingDay[]): Array<Record<string, number | string>> {
  return days.map((day) => {
    const row: Record<string, number | string> = { day: day.day, no_signal: n(day.no_signal) };
    for (const { key } of ROUTING_SERIES) row[key] = n(day.by_signal?.[key]);
    return row;
  });
}

interface EventRoutingPanelProps {
  /** The window in hours the days cover. */
  hours: number;
  /** `routing_by_day` from `GET /api/metrics/noise-reduction` (the lazy wrapper reads it). */
  days: NoiseRoutingDay[];
  /** Injectable for tests: `GET /api/events-routing`. */
  loadSummary?: () => Promise<EventsRoutingSummary>;
}

function RoutingTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ name?: string; value?: number; color?: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-elev2">
      <div className="mb-1 font-medium text-foreground">{label}</div>
      <ul className="space-y-0.5">
        {payload
          .filter((p) => n(p.value) > 0)
          .map((p) => (
            <li key={p.name} className="flex items-center gap-2">
              <span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: p.color }} />
              <span className="text-muted-foreground">{p.name}</span>
              <span className="ml-auto tabular-nums text-foreground">{fmtNumber(p.value ?? 0)}</span>
            </li>
          ))}
      </ul>
    </div>
  );
}

const FIGURES: ReadonlyArray<{ key: 'forwarded' | 'no_signal' | 'deferred_share' | 'deferred_cap'; label: string }> = [
  { key: 'forwarded', label: 'Sent on a signal' },
  { key: 'no_signal', label: 'New event activity' },
  { key: 'deferred_share', label: 'Stopped by the events share' },
  { key: 'deferred_cap', label: 'Deferred by the per-poll cap' },
];

/** Days with any routing count (a line needs two to draw a segment). */
function activeDays(days: readonly NoiseRoutingDay[]): number {
  return days.filter(
    (d) =>
      n(d.no_signal) + n(d.deferred_share) + n(d.deferred_cap) +
        Object.values(d.by_signal ?? {}).reduce<number>((sum, v) => sum + n(v), 0) >
      0,
  ).length;
}

export const ROUTING_EMPTY_TEXT = 'No event clusters in this window.';
export const ROUTING_UNDECLARED_ONLY_TEXT = 'No feed declared as Events sent records in this window.';
export const ROUTING_NONE_SENT_TEXT = 'None sent on a signal in this window.';

export function EventRoutingPanel({ hours, days, loadSummary }: EventRoutingPanelProps) {
  const windowHours = Math.max(24, Math.round(hours || 24));
  const [mode, setMode] = React.useState<'signal' | 'volume' | null>(null);
  const navigate = useNavigateOptional();

  React.useEffect(() => {
    let live = true;
    const read = loadSummary ?? (() => import('@/lib/api-events-routing').then((m) => m.getEventsRouting()));
    read()
      .then((summary) => {
        if (live) setMode(summary.mode);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [loadSummary]);

  const caption = windowHours % 24 === 0 ? `last ${windowHours / 24} day${windowHours === 24 ? '' : 's'}, UTC days` : 'UTC days';
  let body: React.ReactNode;
  {
    const totals = routingTotals(days);
    // Only feeds declared as Events count here: a window whose routing came only from feeds that
    // declare no role (routed on the routing score as before 0.2.1) is empty, and says why.
    const empty = totals.forwarded + totals.noSignal + totals.deferredShare + totals.deferredCap === 0 &&
      days.every((d) => !n(d.by_signal?.volume));
    const undeclaredOnly = empty && days.some((d) => n(d.undeclared_volume) > 0);
    if (empty) {
      body = (
        <div className="space-y-1" data-testid="event-routing-empty">
          <p className="text-sm text-muted-foreground">{undeclaredOnly ? ROUTING_UNDECLARED_ONLY_TEXT : ROUTING_EMPTY_TEXT}</p>
          {undeclaredOnly ? (
            <Button
              variant="link"
              size="sm"
              className="h-auto min-h-6 px-0"
              data-testid="event-routing-set-role"
              onClick={() => navigate('settings', { section: 'advanced', anchor: 'advanced-event-routing' })}
            >
              Sources that do not declare a role
            </Button>
          ) : null}
        </div>
      );
    } else {
      const rows: Array<Record<string, number | string>> = routingRows(days).map((row) => ({
        ...row,
        label: formatDay(`${row.day}T00:00:00Z`, { zone: 'utc', year: 'auto' }),
      }));
      const values: Record<(typeof FIGURES)[number]['key'], number> = {
        forwarded: totals.forwarded,
        no_signal: totals.noSignal,
        deferred_share: totals.deferredShare,
        deferred_cap: totals.deferredCap,
      };
      const series = ROUTING_SERIES.filter(({ key }) => rows.some((row) => n(row[key]) > 0));
      // One day of data draws the line as a dot (a single point is no segment).
      const fewDays = activeDays(days) < 2;
      body = (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4" data-testid="event-routing-figures">
            {FIGURES.map(({ key, label }) => (
              <div key={key} className="flex min-w-0 flex-col" data-routing-figure={key}>
                <dt className="flex-1 break-words text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums text-foreground">
                  <ExplainTrigger explanation={explainRoutingFigure({ key, value: values[key], days: totals.days })}>
                    <span>{fmtNumber(values[key])}</span>
                  </ExplainTrigger>
                </dd>
              </div>
            ))}
          </dl>
          {series.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="event-routing-none-sent">
              {ROUTING_NONE_SENT_TEXT}
            </p>
          ) : (
          <div
            role="img"
            aria-label={`Event clusters sent to an investigation per UTC day, by signal: ${fmtNumber(totals.forwarded)} in the window.`}
            data-testid="event-routing-chart"
          >
            <p aria-hidden className="mb-1 text-xs font-medium text-muted-foreground">
              Sent to an investigation, by signal
            </p>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={rows} syncId="event-routing" margin={{ top: 4, right: 8, bottom: 8, left: 0 }}>
                  <CartesianGrid vertical={false} stroke={token('border')} strokeDasharray="3 3" />
                  <XAxis dataKey="label" hide />
                  <YAxis allowDecimals={false} width={36} interval={0} tick={{ fontSize: 11, fill: token('muted-foreground') }} tickLine={false} axisLine={false} />
                  <Tooltip content={<RoutingTooltip />} cursor={{ fill: token('muted'), opacity: 0.4 }} />
                  {series.map(({ key, label }) => (
                    <Bar
                      key={key}
                      dataKey={key}
                      name={label}
                      stackId="sent"
                      fill={key === 'volume' ? token('muted-foreground') : categorical(ROUTING_SERIES.findIndex((s) => s.key === key))}
                      isAnimationActive={false}
                    />
                  ))}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
          )}
          {series.length ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Chart key">
            {series.map(({ key, label }) => (
              <li key={key} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="inline-block size-2.5 rounded-sm"
                  style={{ background: key === 'volume' ? token('muted-foreground') : categorical(ROUTING_SERIES.findIndex((s) => s.key === key)) }}
                />
                {label}
              </li>
            ))}
          </ul>
          ) : null}
          <div
            role="img"
            aria-label={`New event activity per UTC day: ${fmtNumber(totals.noSignal)} in the window.`}
            data-testid="event-routing-activity-chart"
          >
            <p aria-hidden className="mb-1 text-xs font-medium text-muted-foreground">
              New event activity, on its own scale
            </p>
            <div className="h-28">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={rows} syncId="event-routing" margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke={token('border')} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: token('muted-foreground') }} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} width={36} tickCount={3} tick={{ fontSize: 11, fill: token('muted-foreground') }} tickLine={false} axisLine={false} />
                  <Tooltip content={<RoutingTooltip />} cursor={{ stroke: token('border') }} />
                  <Line
                    dataKey="no_signal"
                    name="New event activity"
                    type="monotone"
                    stroke={token('foreground')}
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={fewDays ? { r: 3, fill: token('foreground'), strokeWidth: 0 } : false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
          <table className="sr-only">
            <caption>Event routing per UTC day</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                {series.map(({ key, label }) => (
                  <th key={key} scope="col">
                    {label}
                  </th>
                ))}
                <th scope="col">New event activity</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={String(row.day)}>
                  <th scope="row">{String(row.label)}</th>
                  {series.map(({ key }) => (
                    <td key={key}>{fmtNumber(n(row[key]))}</td>
                  ))}
                  <td>{fmtNumber(n(row.no_signal))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {totals.since ? (
            <p className="text-xs text-muted-foreground" data-testid="event-routing-since">
              {`Signal routing since ${formatDay(`${totals.since}T00:00:00Z`, { zone: 'utc' })}. Each count is one routing decision; a re-evaluation is never counted twice.`}
            </p>
          ) : null}
        </div>
      );
    }
  }
  return (
    <Panel
      title="Event routing"
      caption={caption}
      data-testid="event-routing-panel"
      actions={
        <Button
          variant="link"
          size="sm"
          className="h-auto min-h-6 px-0"
          data-testid="event-routing-open-activity"
          onClick={() => navigate('case_manager', { queueScope: 'events' })}
        >
          Open Event activity
        </Button>
      }
    >
      {mode === 'volume' ? (
        <p className="mb-3 text-sm text-muted-foreground" data-testid="event-routing-volume">
          Event routing is on the routing score.
        </p>
      ) : null}
      {body}
    </Panel>
  );
}

export default EventRoutingPanel;
