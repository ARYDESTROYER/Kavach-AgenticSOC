/**
 * The Summary's "Attack chain" module (Round 18; the Round 17 Context's techniques before
 * it): the case's MITRE ATT&CK techniques placed on the tactics in kill-chain order, each
 * technique drawn ONCE (`chain-model.ts`: the reading counts techniques, never tactics).
 *
 *   - One chip per home tactic (the first of a technique's tactics in kill-chain order),
 *     each listing its techniques with "+N tactics" in muted words.
 *   - Under the chips a 15-tick position strip: a home tactic is a filled tick, a tactic a
 *     technique is only also listed under is an outlined tick, the rest a thin rail at 3:1;
 *     one bracket over the strip spans a multi-tactic technique, labelled with its id.
 *   - A narrow module lines the chips up with arrows between different home tactics (never
 *     between the tactics of one technique); a module 48rem wide stands each chip over its
 *     home tactic on the strip, so the position is read from where it stands, and chips
 *     that would overlap take the next row.
 *
 * The caption ("1 technique, listed under 4 tactics") opens the body, so the title row keeps
 * its link at any width. "+N more" opens Threat context on Evidence. The techniques are
 * the triage read's (the bundled corpus only); the AI mapped them, so the module carries
 * the AI tag. Each graphic is `role="img"` with the whole reading; a visually hidden list
 * repeats it (never colour alone: lit ticks carry words and ids, outlines and rails differ
 * in shape).
 *
 * SECURITY (#9): technique names and tactics are the curated corpus's (trusted) and still
 * render as text nodes; ids are checked against the technique id grammar. Read only (#3).
 */
import * as React from 'react';
import { ChevronRight } from 'lucide-react';

import { cn } from '@/lib/cn';

import { useElementWidth } from '@/soc/hooks/useElementWidth';

import type { ChainCell, ChainReading, ChainTechnique } from './chain-model';
import { SrList } from './parts';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

export interface AttackChainModuleProps {
  chain: ChainReading;
  onOpenThreatContext?: () => void;
  className?: string;
}

/** The strip's grid: one column per tactic, the same in every row (brackets, ticks, names). */
function gridColumns(n: number): React.CSSProperties {
  return { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` };
}

/** "+3 tactics" after a technique listed under more than one, its names in the title. */
function AlsoListed({ technique }: { technique: ChainTechnique }) {
  const others = technique.tactics.slice(1);
  if (!others.length) return null;
  return (
    <span className="shrink-0 text-xs text-muted-foreground" title={`Also listed under ${others.join(', ')}`} data-summary-value="count">
      +{others.length} tactic{others.length === 1 ? '' : 's'}
    </span>
  );
}

/** One tick of the strip: filled for a home tactic, outlined when only also listed, a rail otherwise. */
function Tick({ cell }: { cell: ChainCell }) {
  return (
    <span
      title={cell.tactic}
      data-cell-state={cell.state}
      // Forced colours: a home tactic keeps the system highlight, the rail grey (`parts.tsx`).
      data-summary-fill={cell.state === 'home' ? 'accent' : cell.state === 'also' ? undefined : 'muted'}
      className={cn(
        'self-center rounded-full',
        cell.state === 'home'
          ? 'h-2.5 bg-primary'
          : cell.state === 'also'
            ? 'h-2.5 border-2 border-primary bg-transparent'
            : 'h-1 bg-border-strong',
      )}
    />
  );
}

/** Brackets over the strip, one row each, then the ticks (shared by both forms). */
function StripRows({ chain }: { chain: ChainReading }) {
  const n = chain.cells.length;
  return (
    <>
      {chain.spans.map((span) => (
        <div key={span.id} className="grid gap-x-1" style={gridColumns(n)} data-chain-span={span.id}>
          <span
            className="flex min-w-0 flex-col"
            style={{ gridColumn: `${span.from + 1} / ${span.to + 2}` }}
          >
            <span className="truncate font-mono text-xs leading-4 text-primary" data-summary-value="id">
              {span.id}
            </span>
            <span className="mt-0.5 h-1.5 rounded-t-sm border-x-2 border-t-2 border-primary/70" />
          </span>
        </div>
      ))}
      <div className="mt-1 grid h-3 gap-x-1" style={gridColumns(n)} data-testid="summary-chain-ticks">
        {chain.cells.map((cell) => (
          <Tick key={cell.tactic} cell={cell} />
        ))}
      </div>
    </>
  );
}

function CompactChain({ chain }: { chain: ChainReading }) {
  return (
    <div aria-hidden>
      <ol className="flex flex-wrap items-stretch gap-x-1.5 gap-y-2">
        {chain.groups.map((group, i) => (
          <li key={group.tactic || 'none'} className="flex min-w-0 max-w-full items-center gap-1.5">
            {/* An arrow joins two different home tactics, never the tactics of one technique. */}
            {i > 0 ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
            <GroupChip group={group} />
          </li>
        ))}
      </ol>
      <div className="mt-4">
        <StripRows chain={chain} />
        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>{chain.cells[0]?.tactic}</span>
          <span>{chain.cells[chain.cells.length - 1]?.tactic}</span>
        </div>
      </div>
    </div>
  );
}

/** An anchored chip starts at least this many columns from the strip's end, so it has room. */
const CHIP_ROOM = 4;

/** One home tactic's chip: the tactic, then each technique with its id, name and "+N tactics". */
function GroupChip({ group }: { group: ChainReading['groups'][number] }) {
  return (
    <div
      className="w-fit min-w-0 max-w-full rounded-lg border border-primary/40 bg-primary/10 px-3 py-2"
      data-home-tactic={group.tactic || 'none'}
    >
      <p className={cn('text-sm font-semibold', group.tactic ? 'text-foreground' : 'text-muted-foreground')}>
        {group.tactic || 'No tactic listed'}
      </p>
      <ul className="mt-0.5 space-y-0.5">
        {group.techniques.map((t) => (
          <li key={t.id} className="flex min-w-0 items-baseline gap-1.5 text-xs" data-technique={t.id}>
            <span className="shrink-0 font-mono tabular-nums text-primary" data-summary-value="id">
              {t.id}
            </span>
            {t.name ? (
              <span className="min-w-0 truncate text-foreground" title={t.name}>
                {t.name}
              </span>
            ) : null}
            <AlsoListed technique={t} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The wide form (a 48rem module): each chip sits over its home tactic on the strip, so the
 * kill-chain position is read from where the chip stands, not from arrows. Each chip runs
 * from its home to the strip's end and is as wide as its words, so a second chip takes the
 * next row and the chips step down the kill chain in order.
 */
function AnchoredChain({ chain }: { chain: ChainReading }) {
  const n = chain.cells.length;
  return (
    <div aria-hidden>
      <div className="grid gap-x-1 gap-y-2" style={gridColumns(n)}>
        {chain.groups.map((group) => {
          const home = group.tactic ? chain.cells.findIndex((c) => c.tactic === group.tactic) : n - CHIP_ROOM;
          const start = Math.max(0, Math.min(home, n - CHIP_ROOM));
          // From its home to the strip's end: the chip is as wide as its words, and a second
          // chip takes the next row, so the chips step down the kill chain in order.
          return (
            <div key={group.tactic || 'none'} className="flex min-w-0" style={{ gridColumn: `${start + 1} / -1` }} data-anchor={home}>
              <GroupChip group={group} />
            </div>
          );
        })}
      </div>
      <div className="mt-3">
        <StripRows chain={chain} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground">
        <span>{chain.cells[0]?.tactic}</span>
        <span>{chain.cells[n - 1]?.tactic}</span>
      </div>
    </div>
  );
}

/** From this module width, in pixels (48rem), each chip stands over its home tactic. */
export const ANCHORED_FROM_PX = 768;

export function AttackChainModule({ chain, onOpenThreatContext, className }: AttackChainModuleProps) {
  const [bodyEl, setBodyEl] = React.useState<HTMLDivElement | null>(null);
  const width = useElementWidth(bodyEl);
  const anchored = width !== null && width >= ANCHORED_FROM_PX;
  return (
    <SummaryModule
      id="attack-chain"
      title="Attack chain"
      provenance="ai"
      link={
        <SummaryLink onClick={onOpenThreatContext} testId="summary-link-threat">
          Threat context
        </SummaryLink>
      }
      className={className}
    >
      <p className="-mt-1 mb-3 text-sm text-muted-foreground" data-testid="summary-chain-caption">
        <span data-summary-value="count">{chain.caption}</span>
      </p>
      <div ref={setBodyEl}>
        <div
          role="img"
          aria-label={chain.name}
          data-summary-graphic=""
          data-testid="summary-chain-strip"
          data-form={chain.form}
          data-chain-layout={anchored ? 'anchored' : 'flow'}
        >
          {/* A narrow module lines the chips up with arrows; a wide one stands each over
              its home tactic on the strip (measured, so only one is drawn). */}
          {anchored ? <AnchoredChain chain={chain} /> : <CompactChain chain={chain} />}
        </div>
        <SrList
          label="ATT&CK techniques"
          items={chain.techniques.map((t) => {
            const label = `${t.id}${t.name ? ` ${t.name}` : ''}`;
            if (!t.home) return `${label}: no tactic listed`;
            const others = t.tactics.slice(1);
            return `${label}: ${t.home}${others.length ? `, also listed under ${others.join(', ')}` : ''}`;
          })}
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
