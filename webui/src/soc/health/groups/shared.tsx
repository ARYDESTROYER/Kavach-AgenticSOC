/**
 * What every Health group reads: the reading, the viewer's time formatters and grants, and
 * the trend series of the chosen window (HEALTH SPEC 6.5, 6.6).
 */
import * as React from 'react';

import type { BoundTimeFormat } from '@/soc/appearance';
import { TimeText } from '@/soc/components/TimeText';
import type { HealthHistory, HealthUnknownId, RuntimeHealth } from '@/lib/types-health';

import type { CanFn } from '../health-view';
import { HealthTrend, type HealthTrendProps, type TrendWindowName } from '../HealthTrend';

/** The series of the day window (health SPEC 5.1); every other series is hour only. */
export const DAY_SERIES: ReadonlySet<string> = new Set([
  'rss_bytes',
  'cpu_percent',
  'loop_p99_ms',
  'store_ms',
  'api_requests',
  'api_server_errors',
  'llm_calls',
  'llm_errors',
]);

export interface TrendSource {
  /** The window the Hour or Day control chose. */
  window: TrendWindowName;
  /** The reading's own history (the chosen window). */
  history: HealthHistory | null;
  /** The hour history, for the series that have no day form. */
  hourHistory: HealthHistory | null;
}

export interface GroupProps {
  health: RuntimeHealth;
  t: BoundTimeFormat;
  can: CanFn;
  trends: TrendSource;
}

/** An unknown's reason, when the reading lists it. */
export function unknownReason(health: RuntimeHealth, id: HealthUnknownId): string | null {
  return health.summary.unknowns.find((u) => u.id === id)?.reason ?? null;
}

/** The points of one series in the chosen window, or the hour series when it has no day form. */
export function seriesFor(
  trends: TrendSource,
  id: string,
): { points: (number | null)[] | null; window: TrendWindowName; startedAt: string | null } {
  const useDay = trends.window === 'day' && DAY_SERIES.has(id);
  const history = useDay ? trends.history : trends.window === 'day' ? trends.hourHistory : trends.history;
  return {
    points: history?.series[id] ?? null,
    window: useDay ? 'day' : 'hour',
    startedAt: history?.started_at ?? null,
  };
}

export interface RowTrendProps extends Omit<HealthTrendProps, 'points' | 'window' | 'collectingSince' | 'failures'> {
  trends: TrendSource;
  t: BoundTimeFormat;
  series: string;
  failuresSeries?: string;
  /** Scale each point before it is drawn (processor time as a share of the cores). */
  map?: (value: number) => number;
  /** The process start, the fallback for "Collecting since". */
  fallbackSince: string;
}

/** A row's trend in the chosen window (or the hour, for a series with no day form). */
export function RowTrend({ trends, t, series, failuresSeries, map, fallbackSince, ...rest }: RowTrendProps) {
  const main = seriesFor(trends, series);
  const failures = failuresSeries ? seriesFor(trends, failuresSeries).points : null;
  const points = React.useMemo(
    () => (map && main.points ? main.points.map((v) => (v === null ? null : map(v))) : main.points),
    [main.points, map],
  );
  return (
    <HealthTrend
      {...rest}
      points={points}
      failures={failures}
      window={main.window}
      collectingSince={t.dayTime(main.startedAt ?? fallbackSince)}
    />
  );
}

/** A time that reads relative within the hour and as a day and time otherwise; "Never" when absent. */
export function WhenText({ value, never = 'Never' }: { value: string | null | undefined; never?: string }) {
  if (!value) return <span className="text-muted-foreground">{never}</span>;
  const at = Date.parse(value);
  const recent = Number.isFinite(at) && Math.abs(Date.now() - at) < 3_600_000;
  return <TimeText value={value} kind={recent ? 'relative' : 'dayTime'} />;
}
