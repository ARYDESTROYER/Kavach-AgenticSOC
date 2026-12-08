/**
 * The Summary's "Attack chain" module (Round 18; the Round 17 Context's techniques before
 * it): the case's MITRE ATT&CK techniques placed on the tactics in kill-chain order.
 *
 *   - One or two lit tactics: compact connected chips (the tactic, then its technique ids and
 *     names) over a 15-tick position strip that shows where in the chain they sit.
 *   - Three or more: the full strip of tactic cells, lit cells carrying their technique ids.
 *
 * "+N more" opens Threat context on Evidence. The techniques are the triage read's (the
 * bundled corpus only); the AI mapped them, so the module carries the AI tag. Each graphic is
 * `role="img"` with the whole reading; a visually hidden list repeats it (never colour
 * alone: lit cells carry words and ids, unlit ones are muted ticks).
 *
 * SECURITY (#9): technique names and tactics are the curated corpus's (trusted) and still
 * render as text nodes; ids are checked against the technique id grammar. Read only (#3).
 */
import { ChevronRight } from 'lucide-react';

import { ATTACK_TACTIC_SHORT } from '@/lib/attack-tactics';
import { cn } from '@/lib/cn';

import type { ChainReading } from './chain-model';
import { SrList } from './parts';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

export interface AttackChainModuleProps {
  chain: ChainReading;
  onOpenThreatContext?: () => void;
  className?: string;
}

function PositionStrip({ chain }: { chain: ChainReading }) {
  return (
    <div className="mt-4" aria-hidden>
      <div className="flex gap-1" data-testid="summary-chain-ticks">
        {chain.cells.map((cell) => (
          <span
            key={cell.tactic}
            title={cell.tactic}
            data-lit={cell.lit ? '' : undefined}
            className={cn('h-2 flex-1 rounded-full', cell.lit ? 'bg-primary' : 'bg-muted')}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-2xs text-muted-foreground">
        <span>{chain.cells[0]?.tactic}</span>
        <span>{chain.cells[chain.cells.length - 1]?.tactic}</span>
      </div>
    </div>
  );
}

export function AttackChainModule({ chain, onOpenThreatContext, className }: AttackChainModuleProps) {
  const litCount = chain.lit.length;
  const caption = `${litCount.toLocaleString()} of ${chain.cells.length.toLocaleString()} tactics`;
  return (
    <SummaryModule
      id="attack-chain"
      title="Attack chain"
      provenance="ai"
      caption={<span data-summary-value="count">{caption}</span>}
      link={
        <SummaryLink onClick={onOpenThreatContext} testId="summary-link-threat">
          Threat context
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/chain">
        {chain.form === 'full' ? (
          // The full strip needs a 40rem module; a narrower one draws the compact chips.
          <div
            role="img"
            aria-label={chain.name}
            data-testid="summary-chain-strip"
            data-form="full"
            className="hidden gap-1 @[40rem]/chain:grid @[40rem]/chain:grid-cols-5 @[60rem]/chain:grid-cols-[repeat(15,minmax(0,1fr))]"
          >
            {chain.cells.map((cell) => (
              <div
                key={cell.tactic}
                data-lit={cell.lit ? '' : undefined}
                className={cn(
                  'min-h-16 min-w-0 rounded-md px-1.5 py-1.5',
                  cell.lit ? 'border border-primary/40 bg-primary/10' : 'bg-muted/60',
                )}
              >
                <p
                  className={cn('text-2xs font-medium leading-tight', cell.lit ? 'text-foreground' : 'text-muted-foreground')}
                  title={cell.tactic}
                  data-summary-value="quoted"
                >
                  {ATTACK_TACTIC_SHORT[cell.tactic] ?? cell.tactic}
                </p>
                {cell.lit ? (
                  <ul className="mt-1 space-y-0.5">
                    {cell.lit.techniques.map((t) => (
                      <li key={t.id} className="truncate font-mono text-2xs text-primary" title={t.name || t.id} data-summary-value="id">
                        {t.id}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        <div
          role="img"
          aria-label={chain.name}
          data-testid={chain.form === 'full' ? 'summary-chain-chips' : 'summary-chain-strip'}
          data-form="compact"
          className={chain.form === 'full' ? '@[40rem]/chain:hidden' : undefined}
        >
          <ol className="flex flex-wrap items-stretch gap-x-1.5 gap-y-2">
            {chain.lit.map((lit, i) => (
              <li key={lit.tactic} className="flex min-w-0 items-center gap-1.5">
                {i > 0 ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
                <div className="min-w-0 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2" data-lit-tactic={lit.tactic}>
                  <p className="text-sm font-semibold text-foreground">{lit.tactic}</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {lit.techniques.map((t) => (
                      <li key={t.id} className="flex min-w-0 items-baseline gap-1.5 text-xs">
                        <span className="shrink-0 font-mono tabular-nums text-primary" data-summary-value="id">
                          {t.id}
                        </span>
                        {t.name ? (
                          <span className="min-w-0 truncate text-muted-foreground" title={t.name}>
                            {t.name}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ol>
          <PositionStrip chain={chain} />
        </div>
        <SrList
          label="ATT&CK tactics"
          items={chain.lit.map((l) => `${l.tactic}: ${l.techniques.map((t) => `${t.id}${t.name ? ` ${t.name}` : ''}`).join(', ')}`)}
        />
        {chain.more > 0 && onOpenThreatContext ? (
          <button
            type="button"
            onClick={onOpenThreatContext}
            className={cn(QUIET_LINK, 'mt-2 text-xs')}
            data-testid="summary-mitre-more"
            aria-label={`+${chain.more.toLocaleString()} more technique${chain.more === 1 ? '' : 's'} in Threat context`}
          >
            <span data-summary-value="count">+{chain.more.toLocaleString()} more</span>
          </button>
        ) : null}
      </div>
    </SummaryModule>
  );
}

export default AttackChainModule;
