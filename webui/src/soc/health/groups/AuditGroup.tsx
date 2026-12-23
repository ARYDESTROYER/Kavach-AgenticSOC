/**
 * Health › Audit trail (HEALTH SPEC 6.5.8, caption "Writes by this process"; only with
 * `audit:view`). The counts are this server's own audit writer's (HEALTH-D12): the Demo's,
 * a runbook trial's and a replay's writers are never counted.
 */
import { SettingRow } from '@/soc/pages/settings/primitives';
import { TimeText } from '@/soc/components/TimeText';
import type { AuditBlock } from '@/lib/types-health';

import { formatCount } from '../format';
import { pagePerm, sectionState } from '../health-view';
import { HealthGroup, PageLink, RowValue } from '../parts';
import type { GroupProps } from './shared';

export function AuditGroup({ health, t, can, audit }: GroupProps & { audit: AuditBlock }) {
  const perm = pagePerm('audit');
  const canAudit = !perm || can(perm.resource, perm.action);
  return (
    <HealthGroup section="audit" state={sectionState(health, 'audit')} health={health}>
      <SettingRow
        variant="status"
        label="Rows saved"
        help="Last 15 minutes and last hour, by this server's own audit writer."
        status={
          <RowValue>
            {formatCount(audit.writes_15m)} · {formatCount(audit.writes_1h)} in the last hour
          </RowValue>
        }
        action={canAudit ? <PageLink href="#/audit">Audit log</PageLink> : undefined}
      />
      <SettingRow
        variant="status"
        label="Failed writes"
        help="Last 15 minutes and since this server started."
        status={
          <RowValue
            tone={audit.failed_15m > 0 ? 'critical' : 'neutral'}
            second={audit.failing_since ? <>Failing since {t.dayTime(audit.failing_since)}</> : null}
          >
            {formatCount(audit.failed_15m)} · {formatCount(audit.failed_since_start)} since start
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Last saved"
        help="The newest row this server saved."
        status={
          <RowValue>
            {audit.last_write_at ? <TimeText value={audit.last_write_at} kind="stamp" /> : 'None since this server started'}
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="View rows dropped"
        help="Rows recording who viewed audit, logs, case events or Team activity, or copied these diagnostics, that could not be saved."
        status={<RowValue tone={audit.view_rows_dropped > 0 ? 'warning' : 'neutral'}>{formatCount(audit.view_rows_dropped)}</RowValue>}
      />
    </HealthGroup>
  );
}
