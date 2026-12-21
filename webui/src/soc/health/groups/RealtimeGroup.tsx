/**
 * Health › Live updates (HEALTH SPEC 6.5.6, caption "This process"): the event stream every
 * open Console subscribes to. Counts are this process's last 15 minutes.
 */
import { SettingRow } from '@/soc/pages/settings/primitives';

import { formatCount } from '../format';
import { sectionState } from '../health-view';
import { HealthGroup, RowValue } from '../parts';
import { RowTrend, type GroupProps } from './shared';

export function RealtimeGroup({ health, t, trends }: GroupProps) {
  const r = health.realtime;
  return (
    <HealthGroup section="realtime" state={sectionState(health, 'realtime')} health={health}>
      <SettingRow
        variant="status"
        label="Live updates"
        help="Pages update without reloading while this is on."
        status={
          <RowValue>{r.enabled ? `On · heartbeat every ${r.heartbeat_seconds} s` : 'Off (pages refresh on a timer)'}</RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Connected browsers"
        help="Open Console tabs subscribed now."
        status={
          <RowValue
            trend={
              <RowTrend
                trends={trends}
                t={t}
                series="sse_subscribers"
                label="Connected browsers"
                format={(v) => formatCount(v)}
                fallbackSince={health.application.started_at}
              />
            }
          >
            {formatCount(r.subscribers)} of {formatCount(r.max_subscribers)}
          </RowValue>
        }
      />
      <SettingRow variant="status" label="Updates sent" help="Last 15 minutes." status={<RowValue>{formatCount(r.published_15m)}</RowValue>} />
      <SettingRow
        variant="status"
        label="Dropped for slow browsers"
        help="Last 15 minutes; those browsers reload their data."
        status={<RowValue tone={r.dropped_15m > 0 ? 'warning' : 'neutral'}>{formatCount(r.dropped_15m)}</RowValue>}
      />
      <SettingRow
        variant="status"
        label="Disconnected at capacity"
        help="Last 15 minutes."
        status={<RowValue tone={r.evicted_15m > 0 ? 'warning' : 'neutral'}>{formatCount(r.evicted_15m)}</RowValue>}
      />
    </HealthGroup>
  );
}
