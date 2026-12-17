/**
 * Health › Log sources and collection (HEALTH SPEC 6.5.3, caption "Configuration shared;
 * collection by this process"). Collection, the source counts, events, reads turned away
 * (LOGS' read limiter, HEALTH-D32; "Not metered" without it), then the sources table with
 * `sources:read` (list rows below 640 px). Source names and reasons are untrusted text (#9):
 * text nodes only.
 */
import { SettingRow } from '@/soc/pages/settings/primitives';
import { ListRows } from '@/design-system/list-row';
import { StatusDot, type StatusTone } from '@/design-system/status-dot';
import { EmptyState } from '@/soc/components/EmptyState';
import { HelpTip } from '@/soc/components/HelpTip';
import { TimeText } from '@/soc/components/TimeText';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';
import type { SourceRow, SourceRowState } from '@/lib/types-health';

import { HEALTH_COPY, SOURCE_STATE_WORDS } from '../copy';
import { formatCount, formatDuration, formatRate, formatRateValue } from '../format';
import { sectionState } from '../health-view';
import { HealthGroup, PageLink, PhoneRow, RowValue } from '../parts';
import type { GroupProps } from './shared';

const SOURCE_TONES: Record<SourceRowState, StatusTone> = {
  collecting: 'neutral',
  waiting: 'neutral',
  failing: 'critical',
  silent: 'warning',
  off: 'neutral',
  paused: 'neutral',
  receiving: 'neutral',
  not_started: 'neutral',
  retrying: 'warning',
  stopped: 'warning',
};

const CLASS_WORDS: Record<string, string> = { chat: 'Chat', investigation: 'Investigations', review: 'Daily review' };

/**
 * When the source was last polled (pull) or last sent an event (push). In the table the
 * column header names it, so a pull source never polled reads "Never"; a phone row has no
 * header, so it names what never happened ("Never polled", "No event yet").
 */
function LastSeen({ row, phone = false }: { row: SourceRow; phone?: boolean }) {
  if (row.kind === 'push') {
    const at = row.last_event_at ?? null;
    return at ? (
      <>
        Last event <TimeText value={at} kind="relative" />
      </>
    ) : (
      <>{HEALTH_COPY.noEventYet}</>
    );
  }
  const at = row.last_poll_at ?? null;
  if (!at) return <>{phone ? HEALTH_COPY.neverPolled : 'Never'}</>;
  return phone ? (
    <>
      Polled <TimeText value={at} kind="relative" />
    </>
  ) : (
    <TimeText value={at} kind="relative" />
  );
}

function readsText(row: SourceRow): string {
  const granted = row.reads_granted_1h ?? null;
  if (granted === null) return 'Not metered';
  const refused = row.reads_refused_1h ?? 0;
  return refused > 0 ? `${formatCount(granted)} · ${formatCount(refused)} turned away` : formatCount(granted);
}

function ReadsCell({ row }: { row: SourceRow }) {
  const split = row.reads_by_class ?? null;
  const text = readsText(row);
  if (!split) return <>{text}</>;
  const help = Object.entries(split)
    .map(
      ([cls, c]) =>
        `${CLASS_WORDS[cls] ?? cls}: ${formatCount(c.granted)} granted, ${formatCount(c.waited)} waited, ${formatCount(c.refused)} turned away.`,
    )
    .join(' ');
  return (
    <span className="inline-flex items-center gap-1">
      {text}
      <HelpTip text={help} label={`Reads by class for ${row.name}`} alwaysPopover />
    </span>
  );
}

function collectionText(health: GroupProps['health']): { text: string; tone: StatusTone } {
  const c = health.sources.collection;
  switch (c.paused_reason) {
    case 'background_off':
      return { text: 'Not started in this process', tone: 'neutral' };
    case 'kill_switch':
      return { text: 'Paused: the kill switch is on', tone: 'neutral' };
    case 'demo':
      return { text: 'Paused: Demo mode', tone: 'neutral' };
    case 'setup_incomplete':
      return { text: 'Paused: setup is not finished', tone: 'neutral' };
    case 'polling_off':
      return { text: 'Paused: polling is off', tone: 'neutral' };
    default:
      break;
  }
  if (c.pull_sources === 0) return { text: 'No pull sources · receivers collect on their own', tone: 'neutral' };
  if (c.running) return { text: `Running · every ${c.interval_seconds} s`, tone: 'neutral' };
  return { text: 'Stopped', tone: 'critical' };
}

export function SourcesGroup({ health, can }: GroupProps) {
  const s = health.sources;
  const rows = s.rows;
  const collection = collectionText(health);
  const lastPass = s.collection.running && s.collection.pull_sources > 0 ? s.collection.last_pass_at : null;
  const more = rows ? Math.max(0, s.rows_total - rows.length) : 0;

  return (
    <HealthGroup section="sources" state={sectionState(health, 'sources')} health={health}>
      <SettingRow
        variant="status"
        label="Collection"
        help="Pull sources are read on a timer by this process."
        status={
          <RowValue tone={collection.tone}>
            {collection.text}
            {lastPass ? (
              <>
                {' · last pass '}
                <TimeText value={lastPass} kind="relative" />
              </>
            ) : null}
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Sources"
        help="Enabled sources and how many need attention."
        status={
          <RowValue>
            {formatCount(s.enabled)} enabled of {formatCount(s.total)} · {formatCount(s.failing)} failing ·{' '}
            {formatCount(s.silent)} quiet
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Events"
        help="Records collected from every source."
        status={
          <RowValue>
            {formatCount(s.events_24h)} in the last 24 hours · {formatRate(s.events_per_min)}
          </RowValue>
        }
      />
      <SettingRow
        variant="status"
        label="Reads"
        help="Reads by chat, investigations and the daily review share each source; a busy source turns some away."
        status={
          <RowValue tone={(s.reads_refused_sources_1h ?? 0) > 0 ? 'warning' : 'neutral'}>
            {s.reads_refused_sources_1h === null
              ? 'Not metered'
              : s.reads_refused_sources_1h > 0
                ? `Reads from ${s.reads_refused_sources_1h === 1 ? '1 source were' : `${formatCount(s.reads_refused_sources_1h)} sources were`} turned away in the last hour`
                : 'No reads turned away in the last hour'}
          </RowValue>
        }
      />
      {rows === null ? (
        <SettingRow variant="block">
          <p className="text-sm text-muted-foreground">{HEALTH_COPY.sourcesNeedAccess}</p>
        </SettingRow>
      ) : s.total === 0 ? (
        <SettingRow variant="block">
          <EmptyState
            state="first-use"
            compact
            title={HEALTH_COPY.noSourcesTitle}
            description={HEALTH_COPY.noSourcesBody}
            action={can('sources', 'manage') ? <PageLink href="#/sources">{HEALTH_COPY.addSource}</PageLink> : undefined}
          />
        </SettingRow>
      ) : (
        <SettingRow variant="block" bleed>
          <div className="hidden sm:block">
            <Table>
              <TableCaption className="sr-only">Sources</TableCaption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col" className="xl:pl-5">Source</TableHead>
                  <TableHead scope="col">State</TableHead>
                  <TableHead scope="col">Last poll</TableHead>
                  <TableHead scope="col" className="text-right">Behind by</TableHead>
                  <TableHead scope="col" className="text-right">Events a minute</TableHead>
                  <TableHead scope="col" className="text-right xl:pr-5">Reads, last hour</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.source_id} className="hover:bg-transparent">
                    <TableCell className="max-w-[16rem] xl:pl-5">
                      <span className="block break-words font-medium">{row.name}</span>
                      <span className="block text-xs text-muted-foreground">{row.source_type}</span>
                      {row.state === 'failing' && row.reason ? (
                        <span className="mt-0.5 block break-words text-xs text-muted-foreground">{row.reason}</span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <StatusDot tone={SOURCE_TONES[row.state]}>{SOURCE_STATE_WORDS[row.state]}</StatusDot>
                    </TableCell>
                    <TableCell numeric className="text-muted-foreground">
                      <LastSeen row={row} />
                    </TableCell>
                    <TableCell numeric className="text-right">
                      {row.lag_seconds != null ? formatDuration(row.lag_seconds) : '-'}
                    </TableCell>
                    <TableCell numeric className="text-right">
                      {formatRateValue(row.events_per_min)}
                    </TableCell>
                    <TableCell numeric className="text-right xl:pr-5">
                      <ReadsCell row={row} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ListRows aria-label="Sources" className="sm:hidden">
            {rows.map((row) => (
              <PhoneRow
                key={row.source_id}
                title={row.name}
                status={<StatusDot tone={SOURCE_TONES[row.state]}>{SOURCE_STATE_WORDS[row.state]}</StatusDot>}
              >
                <p>
                  <LastSeen row={row} phone /> · {formatRate(row.events_per_min)}
                </p>
                {row.state === 'failing' && row.reason ? <p className="break-words">{row.reason}</p> : null}
              </PhoneRow>
            ))}
          </ListRows>
          {more > 0 ? (
            <div className="border-t border-border/70 px-4 py-3 xl:px-5">
              <PageLink href="#/sources">{`${formatCount(more)} more on Sources`}</PageLink>
            </div>
          ) : null}
        </SettingRow>
      )}
    </HealthGroup>
  );
}
