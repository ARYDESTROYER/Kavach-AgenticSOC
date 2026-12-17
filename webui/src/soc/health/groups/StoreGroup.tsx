/**
 * Health › State store (HEALTH SPEC 6.5.2, caption "Shared by every process"). The first row
 * is what the top bar's status pill reads (HEALTH-D33), computed by the server from this
 * page's read probe; the help line turns a disagreement into a diagnosis.
 */
import * as React from 'react';

import { Button } from '@/ui/button';
import { copyText } from '@/lib/clipboard';
import { SettingRow } from '@/soc/pages/settings/primitives';

import { BACKEND_WORDS, TOP_BAR_WORDS } from '../copy';
import { formatBytes, formatCompactCount, formatMs } from '../format';
import { explainStoreLatency } from '../explain';
import { sectionState } from '../health-view';
import { HealthGroup, NotMeasured, RowValue } from '../parts';
import { RowTrend, unknownReason, type GroupProps } from './shared';

const ES_BYTES_REASON = 'Elasticsearch sizes in bytes are not measured.';

export function StoreGroup({ health, t, trends }: GroupProps) {
  const store = health.store;
  const sizes = store.sizes;
  const migration = store.schema_migration;
  const [copied, setCopied] = React.useState(false);
  const latencyText = `p95 ${formatMs(store.latency_p95_ms_5m)} · ${store.slow_probes} of ${store.probes} slow`;

  const sizeParts = sizes
    ? [
        sizes.cases !== null ? `${formatCompactCount(sizes.cases)} ${sizes.cases === 1 ? 'case' : 'cases'}` : null,
        sizes.audit_rows !== null ? `${formatCompactCount(sizes.audit_rows)} audit ${sizes.audit_rows === 1 ? 'row' : 'rows'}` : null,
        sizes.usage_rows !== null ? `${formatCompactCount(sizes.usage_rows)} usage ${sizes.usage_rows === 1 ? 'row' : 'rows'}` : null,
        sizes.kv_documents !== null
          ? `${formatCompactCount(sizes.kv_documents)} key-value ${sizes.kv_documents === 1 ? 'document' : 'documents'}`
          : null,
      ].filter((p): p is string => p !== null)
    : [];

  return (
    <HealthGroup section="store" state={sectionState(health, 'store')} health={health}>
      <SettingRow
        variant="status"
        label="Top bar status"
        help="What the top bar's status pill shows; it covers the state store and the knowledge corpus only. The top bar also checks that the store accepts writes; if it says the store is unreachable while this group says it answers, the store accepts reads but refuses writes."
        status={<RowValue>{TOP_BAR_WORDS[store.top_bar]}</RowValue>}
      />
      <SettingRow
        variant="status"
        label="Backend"
        help="Where Agentic SOC keeps its own state."
        status={
          store.persistent ? (
            <RowValue>{BACKEND_WORDS[store.backend]}</RowValue>
          ) : (
            <RowValue tone={health.demo_active ? 'neutral' : 'warning'}>In memory (not kept across restarts)</RowValue>
          )
        }
      />
      <SettingRow
        variant="status"
        label="Status"
        help="A read every 30 seconds."
        status={
          store.reachable === null ? (
            <RowValue>No answer yet</RowValue>
          ) : store.reachable ? (
            <RowValue>Answering · {formatMs(store.latency_ms)}</RowValue>
          ) : (
            <RowValue tone="critical">
              {store.last_ok_at
                ? `Not answering since ${t.dayTime(store.last_ok_at)}`
                : 'Not answering since this server started'}
            </RowValue>
          )
        }
      />
      <SettingRow
        variant="status"
        label="Response time"
        help="The slowest 5% of answers in the last 5 minutes, and how many of the last 10 took over 1 second."
        status={
          store.latency_p95_ms_5m === null ? (
            <RowValue>No answer yet</RowValue>
          ) : (
            <RowValue
              tone={store.slow_probes >= 3 ? 'warning' : 'neutral'}
              explanation={explainStoreLatency(store, latencyText)}
              trend={
                <RowTrend
                  trends={trends}
                  t={t}
                  series="store_ms"
                  label="Store response time"
                  format={formatMs}
                  current={store.latency_ms}
                  fallbackSince={health.application.started_at}
                />
              }
            >
              {latencyText}
            </RowValue>
          )
        }
      />
      <SettingRow
        variant="status"
        label="Database upgrade"
        help="The schema upgrade this release applies."
        status={
          migration.state === 'failed' ? (
            <RowValue tone="critical">Failed</RowValue>
          ) : (
            <RowValue>{migration.state === 'ok' ? 'Up to date' : 'Not needed'}</RowValue>
          )
        }
      />
      {migration.state === 'failed' && migration.remediation ? (
        <SettingRow variant="block">
          <div className="space-y-2">
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground">
              {migration.remediation}
            </pre>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void copyText(migration.remediation).then((ok) => setCopied(ok));
              }}
            >
              {copied ? 'Copied' : 'Copy statements'}
            </Button>
          </div>
        </SettingRow>
      ) : null}
      <SettingRow
        variant="status"
        label="Size"
        help="Rows and documents held."
        status={
          sizes === null || sizeParts.length === 0 ? (
            <NotMeasured label="the store sizes" reason={unknownReason(health, 'store.sizes')} />
          ) : (
            <RowValue>
              {sizes.approximate ? 'about ' : ''}
              {sizeParts.join(' · ')}
            </RowValue>
          )
        }
      />
      <SettingRow
        variant="status"
        label="Database size"
        help="Space used by the database."
        status={
          sizes?.database_bytes != null ? (
            <RowValue>{formatBytes(sizes.database_bytes)}</RowValue>
          ) : (
            <NotMeasured
              label="the database size"
              reason={store.backend === 'elasticsearch' ? ES_BYTES_REASON : unknownReason(health, 'store.sizes')}
            />
          )
        }
      />
    </HealthGroup>
  );
}
