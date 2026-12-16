/**
 * Health › Application (HEALTH SPEC 6.5.1, caption "This process"): the server this Console
 * talks to. Version, uptime, memory, processor, event loop delay, the API it serves, open
 * files, the data volume, then a closed Details disclosure with the static facts (threads,
 * peak memory, interpreter and libraries; the versions need `settings:manage`).
 */
import * as React from 'react';
import { ChevronRight } from 'lucide-react';

import { cn } from '@/lib/cn';
import { StatusDot } from '@/design-system/status-dot';
import { SettingRow } from '@/soc/pages/settings/primitives';
import type { DiskReading } from '@/lib/types-health';

import {
  formatBytes,
  formatCount,
  formatDuration,
  formatMs,
  formatPercent,
  formatRate,
  formatShare,
} from '../format';
import { explainApi, explainDisk, explainLoop, explainMemory } from '../explain';
import { sectionState } from '../health-view';
import { HealthGroup, NotMeasured, PageLink, RowValue } from '../parts';
import { RowTrend, unknownReason, type GroupProps } from './shared';

const LIBRARY_NAMES: Record<string, string> = {
  fastapi: 'FastAPI',
  pydantic: 'Pydantic',
  uvicorn: 'Uvicorn',
  sqlalchemy: 'SQLAlchemy',
  elasticsearch: 'Elasticsearch client',
  redis: 'Redis client',
  langgraph: 'LangGraph',
};

const diskText = (disk: DiskReading) =>
  `${formatBytes(disk.free_bytes)} free of ${formatBytes(disk.total_bytes)} (${formatPercent(disk.free_fraction)})`;

const coresText = (cores: number) =>
  `${Number.isInteger(cores) ? cores : (Math.round(cores * 10) / 10).toString()} ${cores === 1 ? 'core' : 'cores'}`;

export function ApplicationGroup({ health, t, can, trends }: GroupProps) {
  const app = health.application;
  const { memory, cpu, event_loop: loop, api, data_volume: disk } = app;
  const started = app.started_at;
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const detailsId = React.useId();
  const stepText = trends.window === 'day' ? 'per 5 min' : `per ${trends.history?.step_seconds ?? 10} s`;
  const shortSha = app.commit_sha && app.commit_sha !== 'unknown' ? app.commit_sha.slice(0, 12) : null;
  const cores = cpu.cores ?? null;
  const versions = Boolean(app.python_implementation && app.python_version);
  const memoryText =
    memory.limit_bytes !== null
      ? `${formatBytes(memory.rss_bytes)} of ${formatBytes(memory.limit_bytes)} (${formatPercent(memory.used_fraction)})`
      : `${formatBytes(memory.rss_bytes)} · no limit set${
          memory.peak_rss_bytes !== null ? ` · peak ${formatBytes(memory.peak_rss_bytes)}` : ''
        }`;
  const loopText = `p99 ${formatMs(loop.p99_ms)} · worst ${formatMs(loop.worst_ms)}`;
  const apiText =
    api.requests === 0
      ? 'No requests yet'
      : `${formatRate(api.per_minute)} · ${formatShare(api.server_error_fraction)} server errors${
          api.latency_p95_ms !== null ? ` · about ${formatMs(api.latency_p95_ms)} p95` : ''
        }`;

  return (
    <HealthGroup section="application" state={sectionState(health, 'application')} health={health}>
      <SettingRow
        variant="status"
        label="Version"
        help="The release this server runs and the commit it was built from."
        status={
          <RowValue
            second={
              app.provenance_complete ? (
                <>Built {t.dayTime(app.build_time)}</>
              ) : (
                <StatusDot tone="warning">Not stamped</StatusDot>
              )
            }
          >
            v{app.version} · {app.release_channel === 'stable' ? 'Stable' : 'Testing'}
            {shortSha ? <> · <span className="font-mono">{shortSha}</span></> : null}
          </RowValue>
        }
        action={
          can('settings', 'manage') ? (
            <PageLink href="#/settings?s=release_updates">Updates &amp; releases</PageLink>
          ) : undefined
        }
      />
      <SettingRow
        variant="status"
        label="Uptime"
        help="How long this server process has run."
        status={
          <RowValue>
            {formatDuration(app.uptime_seconds)} · since {t.dayTime(started)}
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Memory"
        help="Resident memory of this process, against its container's limit."
        status={
          memory.rss_bytes === null ? (
            <NotMeasured label="memory" reason={unknownReason(health, 'process.memory')} />
          ) : (
            <RowValue
              explanation={explainMemory(memory, memoryText)}
              trend={
                <RowTrend
                  trends={trends}
                  t={t}
                  series="rss_bytes"
                  label="Memory"
                  format={formatBytes}
                  current={memory.rss_bytes}
                  fallbackSince={started}
                />
              }
              second={
                memory.limit_bytes !== null && memory.cgroup_usage_bytes !== null
                  ? `Container ${formatBytes(memory.cgroup_usage_bytes)}, including the file cache`
                  : null
              }
            >
              {memoryText}
            </RowValue>
          )
        }
      />
      <SettingRow
        variant="status"
        label="Processor"
        help="Processor time used by this process, as a share of the cores it may use."
        status={
          cpu.percent_1m === null || cores === null ? (
            <NotMeasured label="the processor" reason={unknownReason(health, 'process.cpu')} />
          ) : (
            <RowValue
              trend={
                <RowTrend
                  trends={trends}
                  t={t}
                  series="cpu_percent"
                  label="Processor"
                  map={(v) => v / Math.max(cores, 0.01)}
                  format={(v) => `${Math.round(v)}%`}
                  current={cpu.percent_1m / Math.max(cores, 0.01)}
                  fallbackSince={started}
                />
              }
            >
              {formatPercent(cpu.capacity_fraction ?? cpu.percent_1m / 100 / Math.max(cores, 0.01))} of {coresText(cores)}
            </RowValue>
          )
        }
      />
      <SettingRow
        variant="status"
        label="Event loop delay"
        help="How late the server ran a 100 ms timer; chat, live updates and receivers wait on it."
        status={
          !loop.available || loop.p99_ms === null ? (
            <NotMeasured label="the event loop delay" reason={unknownReason(health, 'event_loop') ?? loop.reason} />
          ) : (
            <RowValue
              explanation={explainLoop(loop, loopText)}
              trend={
                <RowTrend
                  trends={trends}
                  t={t}
                  series="loop_p99_ms"
                  label="Event loop delay"
                  format={formatMs}
                  current={loop.p99_ms}
                  fallbackSince={started}
                />
              }
            >
              {loopText}
            </RowValue>
          )
        }
      />
      <SettingRow
        variant="status"
        label="API"
        help="Requests this process answered in the last 15 minutes, without live updates and health reads."
        status={
          <RowValue
            explanation={api.requests === 0 ? null : explainApi(api, apiText)}
            trend={
              <RowTrend
                trends={trends}
                t={t}
                series="api_requests"
                failuresSeries="api_server_errors"
                variant="bars"
                label="API requests"
                failuresLabel="Server errors"
                maxSuffix={stepText}
                format={(v) => formatCount(v)}
                fallbackSince={started}
              />
            }
          >
            {apiText}
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Open files"
        help="File handles open, of the process limit."
        status={
          app.open_files === null ? (
            <NotMeasured label="open files" reason={unknownReason(health, 'process.open_files')} />
          ) : (
            <RowValue>
              {app.open_files_limit !== null
                ? `${formatCount(app.open_files)} of ${formatCount(app.open_files_limit)}`
                : formatCount(app.open_files)}
            </RowValue>
          )
        }
      />
      <SettingRow
        variant="status"
        label="Data volume"
        help="Free space where exports are written."
        status={
          disk === null ? (
            <NotMeasured label="the data volume" reason={unknownReason(health, 'process.data_volume')} />
          ) : (
            <RowValue explanation={explainDisk(disk, diskText(disk))}>{diskText(disk)}</RowValue>
          )
        }
      />
      <SettingRow variant="block">
        {/* A plain disclosure (a button with aria-expanded and the region it controls): the
            Radix collapsible would split a shared chunk that the entry names. */}
        <button
          type="button"
          aria-expanded={detailsOpen}
          aria-controls={detailsId}
          onClick={() => setDetailsOpen((open) => !open)}
          className="-mx-1 inline-flex min-h-6 items-center gap-1.5 rounded-sm px-1 text-left text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground', detailsOpen && 'rotate-90')} aria-hidden />
          Details
          <span className="font-normal text-muted-foreground">
            · threads and tasks, peak memory, {versions ? 'Python and libraries' : 'platform'}
          </span>
        </button>
        <dl
          id={detailsId}
          className={cn('mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]', !detailsOpen && 'hidden')}
        >
          <dt className="font-medium text-foreground">Threads and tasks</dt>
          <dd className="tabular-nums text-muted-foreground">
            {formatCount(app.threads)} {app.threads === 1 ? 'thread' : 'threads'} · {formatCount(app.asyncio_tasks)}{' '}
            {app.asyncio_tasks === 1 ? 'task' : 'tasks'}
          </dd>
          <dt className="font-medium text-foreground">Peak memory</dt>
          <dd className="tabular-nums text-muted-foreground">
            {memory.peak_rss_bytes !== null ? formatBytes(memory.peak_rss_bytes) : 'Not measured'}
          </dd>
          {/* The interpreter's version needs settings:manage (HEALTH-D9): without it the row
              holds the platform alone and says so. */}
          <dt className="font-medium text-foreground">{versions ? 'Python' : 'Platform'}</dt>
          <dd className="text-muted-foreground">
            <span className="block">
              {versions ? `${app.python_implementation} ${app.python_version} · ${app.platform}` : app.platform}
            </span>
            {Object.keys(app.libraries).length ? (
              <span className="mt-0.5 block">
                {Object.entries(app.libraries)
                  .map(([name, version]) => `${LIBRARY_NAMES[name] ?? name} ${version}`)
                  .join(' · ')}
              </span>
            ) : null}
          </dd>
        </dl>
      </SettingRow>
    </HealthGroup>
  );
}
