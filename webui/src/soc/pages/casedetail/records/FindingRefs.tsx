/**
 * Round 20 (LOGS SPEC 6.2): a finding's event references and stored queries.
 *
 * * "Events: 3 on Corporate Elastic, 1 on Firewall": one chip per source for the `member`
 *   and `sample` references (the events the AI saw); a chip opens the one event sheet on that
 *   source's references, read again through `GET /api/logs/event` (each answers `not_found`,
 *   `aged_out` or `source_unavailable` in the sheet).
 * * "And 10 events from read R2 (not shown to the AI)": the `read` references of a cited
 *   read, apart, opening the same sheet.
 * * Each `queries` entry: the source's name, its language ("KQL"), the query in a `CodeBlock`,
 *   and Open in Logs when the read it came from has a Logs view (`logs_link` on the reads
 *   route, LOGS-D28 and INT-R11); a cited source with no stored query reads "Query too long to store;
 *   open the read in Logs".
 *
 * The event sheet reads `GET /api/logs/event`, which needs `sources:read`: without it (the
 * reads route's `sources_visible` false, or the grant missing) the chips and the unseen line
 * are plain counts, the queries are left out, and one line says why, as the read list does.
 *
 * Every id, index, source name and query is UNTRUSTED text: text nodes and `CodeBlock`
 * only (#9). Nothing here changes the case (#3).
 */
import * as React from 'react';
import { ExternalLink } from 'lucide-react';

import type { Evidence, EvidenceEventRef, InvestigationReadsView } from '@/lib/types';

import { useOptionalAuth } from '@/soc/auth';
import { CodeBlock } from '@/soc/components/CodeBlock';
import { useSourceNames } from '@/soc/components/logs/source-types';
import { pageHash } from '@/soc/router';

import { RefsEventSheet, useRefsSheet } from '../reads/RefsEventSheet';
import { NO_SOURCES_READ_TEXT, languageWord, logsLinkOpts } from '../reads/reads-model';

/** The most queries a finding stores (`EVIDENCE_QUERIES_MAX`). */
const QUERIES_MAX = 4;

/** Whether a finding cites anything: an event id, an event reference or a read. */
export function hasCitation(finding: Evidence): boolean {
  return Boolean(
    (finding.event_ids && finding.event_ids.length) ||
      (finding.event_refs && finding.event_refs.length) ||
      (finding.read_refs && finding.read_refs.length),
  );
}

/** The read id of a reference (`R2.3` and `R2` read `R2`). */
export function readIdOf(ref: Pick<EvidenceEventRef, 'read_ref'>): string | null {
  const value = (ref.read_ref || '').trim();
  const match = /^(R\d{1,2})(\.\d+)?$/.exec(value);
  return match ? match[1] : null;
}

export interface SourceGroup {
  sourceId: string;
  refs: EvidenceEventRef[];
}

/** The `member` and `sample` references, grouped by source in citation order. */
export function seenGroups(finding: Evidence): SourceGroup[] {
  const out: SourceGroup[] = [];
  for (const ref of finding.event_refs ?? []) {
    if (!ref || !ref.source_id || !ref.id || ref.cited === 'read') continue;
    let group = out.find((g) => g.sourceId === ref.source_id);
    if (!group) {
      group = { sourceId: ref.source_id, refs: [] };
      out.push(group);
    }
    group.refs.push(ref);
  }
  return out;
}

export interface ReadGroup {
  readId: string;
  refs: EvidenceEventRef[];
}

/** The `read` references (rows of a cited read the AI was not shown), by read. */
export function unseenGroups(finding: Evidence): ReadGroup[] {
  const out: ReadGroup[] = [];
  for (const ref of finding.event_refs ?? []) {
    if (!ref || !ref.source_id || !ref.id || ref.cited !== 'read') continue;
    const readId = readIdOf(ref) ?? 'a cited read';
    let group = out.find((g) => g.readId === readId);
    if (!group) {
      group = { readId, refs: [] };
      out.push(group);
    }
    group.refs.push(ref);
  }
  return out;
}

/** "3 on Corporate Elastic". */
export function groupWords(count: number, sourceName: string): string {
  return `${count.toLocaleString('en-US')} on ${sourceName}`;
}

/** "And 10 events from read R2 (not shown to the AI)". */
export function unseenWords(group: ReadGroup): string {
  const n = group.refs.length;
  return `And ${n.toLocaleString('en-US')} event${n === 1 ? '' : 's'} from read ${group.readId} (not shown to the AI)`;
}

/**
 * The sources a cited read returned a reference on with no stored query: their rendering was
 * over 4,000 characters and is never cut (SPEC 5.7). Only while fewer than four are stored
 * (a fifth source is left out by the bound, not by its length).
 */
export function tooLongSources(finding: Evidence): string[] {
  const stored = new Set((finding.queries ?? []).map((q) => q.source_id || ''));
  if (stored.size >= QUERIES_MAX) return [];
  const out: string[] = [];
  for (const ref of finding.event_refs ?? []) {
    if (!ref || !ref.source_id || !readIdOf(ref)) continue;
    if (!stored.has(ref.source_id) && !out.includes(ref.source_id)) out.push(ref.source_id);
  }
  return out;
}

/** The read a stored query came from: the first reference on its source with a read. */
function readOfSource(finding: Evidence, sourceId: string): string | null {
  for (const ref of finding.event_refs ?? []) {
    if (ref && ref.source_id === sourceId) {
      const readId = readIdOf(ref);
      if (readId) return readId;
    }
  }
  return null;
}

/** The Logs view of a read on a source, from the newest run's reads, or null. */
function logsHash(reads: InvestigationReadsView | null | undefined, readId: string | null, sourceId: string): string | null {
  if (!reads || !readId) return null;
  const read = (reads.reads ?? []).find((r) => r.read_id === readId && (r.source_id || '') === sourceId);
  const opts = read ? logsLinkOpts(read) : null;
  return opts ? pageHash('logs', opts) : null;
}

const CHIP_CLASS =
  'inline-flex min-h-6 items-center rounded-sm border border-border bg-muted/40 px-1.5 text-xs font-medium text-foreground ' +
  'hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Whether the viewer may open events and queries: the reads route's own answer when it is
 * loaded (`sources_visible`), and the `sources:read` grant (when an auth context is mounted).
 */
export function useSourcesVisible(reads?: InvestigationReadsView | null): boolean {
  const auth = useOptionalAuth();
  const granted = auth ? auth.hasPermission('sources', 'read') : true;
  return granted && reads?.sources_visible !== false;
}

export function FindingRefs({ finding, reads }: { finding: Evidence; reads?: InvestigationReadsView | null }) {
  const names = useSourceNames();
  const sheet = useRefsSheet();
  const visible = useSourcesVisible(reads);
  const nameOf = React.useCallback(
    (sourceId: string): string => {
      const fromReads = (reads?.reads ?? []).find((r) => r.source_id === sourceId && r.source_name)?.source_name;
      const fromQueries = (finding.queries ?? []).find((q) => q.source_id === sourceId && q.source_name)?.source_name;
      return (fromReads || fromQueries || names[sourceId] || sourceId).trim();
    },
    [reads, finding.queries, names],
  );
  const seen = seenGroups(finding);
  const unseen = unseenGroups(finding);
  const queries = visible ? finding.queries ?? [] : [];
  const tooLong = visible ? tooLongSources(finding) : [];
  return (
    <div className="space-y-1.5" data-testid="finding-refs">
      {seen.length ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground" data-testid="finding-ref-groups">
          <span>Events:</span>
          {seen.map((group) =>
            visible ? (
              <button
                key={group.sourceId}
                type="button"
                className={CHIP_CLASS}
                onClick={() => sheet.open(group.refs)}
                data-testid="finding-ref-chip"
              >
                {/* A source name is operator text: plain text. */}
                {groupWords(group.refs.length, nameOf(group.sourceId))}
              </button>
            ) : (
              <span key={group.sourceId} className="text-foreground" data-testid="finding-ref-count">
                {groupWords(group.refs.length, nameOf(group.sourceId))}
              </span>
            ),
          )}
        </div>
      ) : null}
      {unseen.map((group) =>
        visible ? null : (
          <p key={group.readId} className="text-xs text-muted-foreground" data-testid="finding-unseen-count">
            {unseenWords(group)}
          </p>
        ),
      )}
      {!visible && (seen.length || unseen.length || (finding.queries ?? []).length) ? (
        <p className="text-xs text-muted-foreground" data-testid="finding-no-sources-read">
          {NO_SOURCES_READ_TEXT}
        </p>
      ) : null}
      {(visible ? unseen : []).map((group) => (
        <button
          key={group.readId}
          type="button"
          className="block rounded-sm text-left text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => sheet.open(group.refs)}
          data-testid="finding-unseen"
        >
          {unseenWords(group)}
        </button>
      ))}
      {queries.length || tooLong.length ? (
        <ul className="space-y-1" data-testid="finding-queries">
          {queries.map((query, index) => {
            const sourceId = query.source_id || '';
            const href = logsHash(reads, readOfSource(finding, sourceId), sourceId);
            return (
              <li key={`${sourceId}-${index}`} className="min-w-0 space-y-1 text-xs" data-testid="finding-query">
                {/* UNTRUSTED query: a text node inside a CodeBlock fence, wrapped and capped. */}
                <CodeBlock
                  value={query.query || ''}
                  caption={`${nameOf(sourceId) || 'A source'} · ${languageWord(query.language)}`}
                  wrap
                  maxHeightClassName="max-h-24"
                  className="max-w-full"
                />
                {href ? (
                  <a href={href} className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline">
                    <ExternalLink className="size-3.5" aria-hidden />
                    Open in Logs
                  </a>
                ) : null}
              </li>
            );
          })}
          {tooLong.map((sourceId) => (
            <li key={`too-long-${sourceId}`} className="text-xs text-muted-foreground" data-testid="finding-query-too-long">
              {nameOf(sourceId)}: Query too long to store; open the read in Logs
            </li>
          ))}
        </ul>
      ) : null}
      <RefsEventSheet state={sheet.state} onChange={sheet.setState} />
    </div>
  );
}
