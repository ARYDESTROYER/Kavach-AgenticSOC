/**
 * Round 19 (EVT SPEC 5.3): one chip per source the search covers, so a partial answer is
 * honest: the source's own count (with its Explain), or what happened to it in words
 * ("Not searched" with the server's fixed reason, "Did not answer in 8 s", "Could not be
 * read", "Does not allow patterns", "Left out after row 200"), and a quiet "Held in
 * memory" tag for a source searched over the events it holds. A failed or left-out source
 * offers "Try again", which runs the whole search again from the first page. A source that
 * was not searched shows why behind a focusable (?) (a click, a tap or Enter opens it), and
 * a source that failed or was not searched links its name to its page on Test, so the
 * analyst can diagnose it (CON-11). "Queries sent" shows each native source's KQL and Query
 * DSL with Copy. Names, reasons and queries are text (#9).
 */
import * as React from 'react';
import { ChevronDown, Copy } from 'lucide-react';

import { cn } from '@/lib/cn';
import { copyText } from '@/lib/clipboard';
import type { LogExploreSourceStatus } from '@/lib/types-logs';

import { LoadingGlyph } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { SourceMark } from '@/design-system/source-mark';
import { Button } from '@/ui/button';
import { HelpTip } from '@/soc/components/HelpTip';
import { pageHash } from '@/soc/router';

import { explainSourceTotal, totalText } from './explain';

/** Seconds a search waits for one source (the route's default). */
const SEARCH_TIMEOUT_S = 8;

/** The no-KQL sentence (a pattern holding `?`). */
export const NO_KQL_TEXT = 'This query has no KQL form. Copy the Query DSL instead.';

export type SourceState = 'running' | 'ok' | 'skipped' | 'timeout' | 'error' | 'refused' | 'left_out';

/** What a chip says instead of a count. */
export function sourceStateOf(status: LogExploreSourceStatus, running: boolean): SourceState {
  if (running) return 'running';
  if (status.skipped) return 'skipped';
  if (status.left_out_after) return 'left_out';
  if (status.error === 'refused') return 'refused';
  if (status.error === 'timeout') return 'timeout';
  if (status.error || status.ok === false) return 'error';
  return 'ok';
}

export function sourceStateWords(status: LogExploreSourceStatus, state: SourceState): string {
  switch (state) {
    case 'running':
      return 'Searching';
    case 'skipped':
      return 'Not searched';
    case 'timeout':
      return `Did not answer in ${SEARCH_TIMEOUT_S} s`;
    case 'error':
      return 'Could not be read';
    case 'refused':
      return 'Does not allow patterns';
    case 'left_out':
      return `Left out after row ${(status.left_out_after ?? 0).toLocaleString('en-US')}`;
    default:
      return totalText(status.total);
  }
}

export interface SourceStripProps {
  sources: readonly LogExploreSourceStatus[];
  running: boolean;
  sourceTypes: Record<string, string>;
  onRetry: () => void;
}

export function SourceStrip({ sources, running, sourceTypes, onRetry }: SourceStripProps) {
  const [open, setOpen] = React.useState(false);
  const [announce, setAnnounce] = React.useState('');
  const native = sources.filter((s) => s.mode !== 'ring' && !s.skipped && (s.kql || s.dsl));
  if (!sources.length) return null;
  return (
    <div className="min-w-0 space-y-1.5" data-testid="logs-source-strip" data-tour="logs.sources">
      {/* A phone keeps the chips on one scrolling line, so the results stay near the top. The
          list is the containing block of the chips' visually hidden text, so that text never
          widens the page (a phone scrolled sideways into blank space without it). */}
      <ul className="relative -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0" aria-label="Sources searched">
        {sources.map((status) => {
          const state = sourceStateOf(status, running);
          const name = status.source_name || status.source_id;
          const failed = state === 'error' || state === 'timeout' || state === 'refused' || state === 'left_out';
          const reason = state === 'skipped' ? status.skipped_reason ?? undefined : undefined;
          // A source to diagnose: its name opens its page on Test.
          const diagnose = (failed || state === 'skipped') && !running;
          return (
            <li
              key={status.source_id}
              data-state={state}
              data-source={status.source_id}
              className={cn(
                'inline-flex h-7 max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs',
                failed ? 'border-warning/60 bg-warning/10' : 'border-border bg-card',
                state === 'skipped' && 'text-muted-foreground',
              )}
            >
              <SourceMark sourceType={sourceTypes[status.source_id] ?? ''} decorative className="size-3.5 shrink-0 text-muted-foreground" />
              {diagnose ? (
                <a
                  href={pageHash('sources', { sourceId: status.source_id, tab: 'test' })}
                  className="min-w-0 truncate rounded-sm text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title={`Open ${name} in Sources`}
                  data-testid="logs-source-link"
                >
                  {name}
                </a>
              ) : (
                <span className="min-w-0 truncate text-foreground" title={name}>
                  {name}
                </span>
              )}
              {state === 'running' ? (
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <LoadingGlyph className="size-3" />
                  Searching
                </span>
              ) : state === 'ok' ? (
                <ExplainTrigger explanation={explainSourceTotal(status)} className="font-medium tabular-nums">
                  {totalText(status.total)}
                </ExplainTrigger>
              ) : (
                <span className={cn(failed ? 'text-warning-text' : 'text-muted-foreground')}>
                  {sourceStateWords(status, state)}
                  {reason ? <span className="sr-only">{`: ${reason}`}</span> : null}
                </span>
              )}
              {reason ? <HelpTip text={reason} label={`Why ${name} was not searched`} alwaysPopover /> : null}
              {status.mode === 'ring' && !status.skipped ? (
                <span className="rounded-sm bg-muted px-1 text-2xs text-muted-foreground">Held in memory</span>
              ) : null}
              {failed && !running ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="rounded-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Try again: ${name}`}
                >
                  Try again
                </button>
              ) : null}
            </li>
          );
        })}
        {native.length ? (
          <li>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              Queries sent
              <ChevronDown className={cn('size-3.5 transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
            </Button>
          </li>
        ) : null}
      </ul>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      {open && native.length ? (
        // The muted code surface, not a card (Round 21 UIG2-D15).
        <ul className="space-y-2 rounded-md bg-muted/40 p-3 text-xs" data-testid="logs-queries-sent">
          {native.map((status) => {
            const name = status.source_name || status.source_id;
            return (
              <li key={status.source_id} className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">{name}</span>
                  {status.kql ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 gap-1 px-2 text-xs"
                      onClick={async () => setAnnounce((await copyText(status.kql ?? '')) ? 'Copied the query.' : 'Could not copy the query.')}
                    >
                      <Copy className="size-3" aria-hidden />
                      Copy query
                    </Button>
                  ) : null}
                  {status.dsl ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 gap-1 px-2 text-xs"
                      onClick={async () =>
                        setAnnounce((await copyText(JSON.stringify(status.dsl, null, 2))) ? 'Copied the Query DSL.' : 'Could not copy the Query DSL.')
                      }
                    >
                      <Copy className="size-3" aria-hidden />
                      Copy Query DSL
                    </Button>
                  ) : null}
                </div>
                {status.kql ? (
                  <code className="block break-all rounded bg-muted px-1.5 py-1 font-mono text-foreground">{status.kql}</code>
                ) : (
                  <p className="text-muted-foreground">{NO_KQL_TEXT}</p>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export default SourceStrip;
