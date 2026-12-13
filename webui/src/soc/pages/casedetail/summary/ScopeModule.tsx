/**
 * The Summary's "Scope" module (Round 18; the Round 17 Detection's entity row before it):
 * who and what the case touches.
 *
 *   - WHO TOUCHED WHAT: with the lazy events read, a small flow from the events' sources to
 *     their targets (`scope-model.ts`), each node a value with its role words, Internal or
 *     External, Copy and Ask AI; one connector says how many events go between them. A
 *     single pair draws side by side in a wide module, otherwise the sources stack over the
 *     targets.
 *   - The primary IP carries its reputation as recorded at scoring: a small meter and the
 *     words ("Malicious, at scoring"), never a fresh lookup and never colour alone.
 *   - The other values the events name, one row each. When every value is in every event the
 *     caption says it once ("each in all 9 events") and no bar is drawn; bars show only
 *     when the counts differ, beside the value in a wide module and under it in a narrow one,
 *     so a value is never cut to make room for a bar.
 *
 * Without the events read (no access, aged out, a push source, the source unavailable) the
 * rows are the primary entity and the recorded rule values, and one muted line says why
 * (critique 6.2).
 *
 * Each graphic is `role="img"` with its reading in words. SECURITY (#9): every value is
 * UNTRUSTED source data, inside an InlineCode fence or a text node. Ask AI opens a NEW
 * Workspace chat, never this case's chat (#5). Read only (#3).
 */
import { ArrowDown, ArrowRight, Globe, ScrollText, Server, Target, User } from 'lucide-react';

import { cn } from '@/lib/cn';
import { explainMemberRetention } from '@/lib/explain/events-routing';
import { ExplainTrigger } from '@/design-system/explain';

import { InlineCode } from '@/soc/components/CodeBlock';

import { AskAi } from '../AskAi';
import { CopyChip } from '../shared';
import { SrList, TRACK } from './parts';
import {
  copyLabel,
  type ScopeFlow,
  type ScopeFlowNode,
  type ScopeReading,
  type ScopeReputation,
  type ScopeRetention,
  type ScopeRole,
  type ScopeRow,
} from './scope-model';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

const ROLE_ICON: Record<ScopeRole, typeof Globe> = {
  source: Globe,
  destination: Target,
  user: User,
  host: Server,
  rule: ScrollText,
};

/** Each at 3:1 or more on the panel (the light medium fill is not: its panel text step is). */
const REPUTATION_FILL: Record<ScopeReputation['tier'], string> = {
  malicious: 'bg-critical',
  suspicious: 'bg-high',
  low: 'bg-medium-text',
  clean: 'bg-success',
};

const REPUTATION_INK: Record<ScopeReputation['tier'], string> = {
  malicious: 'text-critical-text',
  suspicious: 'text-high-text',
  low: 'text-medium-text',
  clean: 'text-success-text',
};

function eventWords(n: number): string {
  return `${n.toLocaleString('en-US')} event${n === 1 ? '' : 's'}`;
}

/** The primary IP's recorded reputation: a 0 to 100 meter and its words. */
function ReputationMark({ reputation }: { reputation: ScopeReputation }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5" data-testid="summary-scope-reputation" data-tier={reputation.tier}>
      <span role="img" aria-label={reputation.name} data-summary-graphic="" className={cn('relative h-1.5 w-12 shrink-0', TRACK)}>
        <span
          aria-hidden
          data-summary-fill=""
          className={cn('absolute inset-y-0 left-0 rounded-full', REPUTATION_FILL[reputation.tier])}
          style={{ width: `${Math.max(4, reputation.value)}%` }}
        />
      </span>
      <span className={cn('min-w-0 text-xs font-medium', REPUTATION_INK[reputation.tier])}>{reputation.words}</span>
    </span>
  );
}

/** A value with its glyph, Copy and Ask AI; the value is cut only past the module's width. */
function ValueLine({ role, value, type, primary, label }: { role: ScopeRole; value: string; type: string; primary: boolean; label: string }) {
  const Icon = ROLE_ICON[role];
  return (
    <span className="group/ask flex min-w-0 items-center gap-1.5">
      <Icon className={cn('size-4 shrink-0', primary ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
      {/* UNTRUSTED value: inside an InlineCode fence, cut with the whole value in its title. */}
      <InlineCode className="min-w-0 truncate break-normal text-xs" title={value} data-summary-value="quoted">
        {value}
      </InlineCode>
      {/* Named by the value (UNTRUSTED, an attribute React escapes), so a screen reader
          tells two Copy buttons apart (WCAG 2.4.6). */}
      <CopyChip value={value} label={copyLabel(label, value)} compact />
      {type ? <AskAi type={type} value={value} /> : null}
    </span>
  );
}

function FlowNode({ node, reputation }: { node: ScopeFlowNode; reputation: ScopeReputation | null }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-background/60 px-3 py-1.5" data-flow-node={node.role} data-primary={node.primary ? '' : undefined}>
      <ValueLine role={node.role} value={node.value} type={node.type} primary={node.primary} label={node.roleWords} />
      <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pl-[22px] text-xs text-muted-foreground">
        <span>{[node.roleWords, node.scope].filter(Boolean).join(' · ')}</span>
        {node.primary && reputation ? <ReputationMark reputation={reputation} /> : null}
      </p>
    </div>
  );
}

/** Who touched what: the sources, a connector with the events between them, the targets. */
function FlowView({ flow, reputation }: { flow: ScopeFlow; reputation: ScopeReputation | null }) {
  const pair = flow.edges.length === 1 && flow.from.length === 1 && flow.to.length === 1;
  const events = flow.edges.reduce((t, e) => t + e.count, 0);
  const words = pair ? eventWords(events) : `${eventWords(events)}, ${flow.edges.length.toLocaleString('en-US')} pairs`;
  return (
    // A group, never an image: its nodes hold Copy and Ask AI buttons, the role and scope
    // words and the reputation meter, which an image's presentational children would hide
    // (axe nested-interactive). The connector alone is the graphic, named with the whole
    // reading.
    <div role="group" aria-label="Who touched what" data-testid="summary-scope-flow" data-flow={pair ? 'pair' : 'groups'}>
      <div className={cn('grid min-w-0 gap-y-0', pair && '@[36rem]/scope:grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)] @[36rem]/scope:items-center')}>
        <div className="min-w-0 space-y-2">
          {flow.from.map((n) => (
            <FlowNode key={n.key} node={n} reputation={reputation} />
          ))}
        </div>
        {/* The connector: down between stacked groups, across between a wide pair. */}
        <div
          role="img"
          aria-label={flow.name}
          data-summary-graphic=""
          data-testid="summary-scope-connector"
          className={cn('flex w-fit items-center gap-2 py-1.5 pl-[19px]', pair && '@[36rem]/scope:w-auto @[36rem]/scope:flex-col @[36rem]/scope:gap-0.5 @[36rem]/scope:py-0 @[36rem]/scope:pl-0')}
        >
          <span aria-hidden className={cn('flex flex-col items-center text-muted-foreground', pair && '@[36rem]/scope:hidden')}>
            <span className="h-3 w-0.5 bg-border-strong" data-summary-fill="muted" />
            <ArrowDown className="-mt-1 size-3.5" />
          </span>
          <span aria-hidden className={cn('hidden items-center text-muted-foreground', pair && '@[36rem]/scope:flex')}>
            <span className="h-0.5 w-14 bg-border-strong" data-summary-fill="muted" />
            <ArrowRight className="-ml-1 size-3.5" />
          </span>
          <span className="text-xs font-medium tabular-nums text-foreground" data-summary-value="count">
            {words}
          </span>
        </div>
        <div className="min-w-0 space-y-2">
          {flow.to.map((n) => (
            <FlowNode key={n.key} node={n} reputation={reputation} />
          ))}
        </div>
      </div>
    </div>
  );
}

function CountBar({ row, max }: { row: ScopeRow; max: number }) {
  if (row.count === null) return null;
  const words = eventWords(row.count);
  return (
    <div className="min-w-0">
      <div role="img" aria-label={`${words} name ${row.value}`} data-summary-graphic="" className={cn('relative h-1.5 w-full overflow-hidden', TRACK)} data-testid="summary-scope-bar">
        <span
          aria-hidden
          data-summary-fill={row.primary ? 'accent' : ''}
          className={cn('absolute inset-y-0 left-0 rounded-full', row.primary ? 'bg-primary' : 'bg-info')}
          style={{ width: `${max > 0 ? Math.max(4, (row.count / max) * 100) : 0}%` }}
        />
      </div>
      <p className="mt-0.5 text-right text-xs tabular-nums text-muted-foreground" data-summary-value="count">
        {words}
      </p>
    </div>
  );
}

export interface ScopeModuleProps {
  scope: ScopeReading;
  /** Round 19 (EVR): the references a busy case keeps against every event it attached. */
  retention?: ScopeRetention | null;
  onOpenEntities?: () => void;
  className?: string;
}

export function ScopeModule({ scope, retention = null, onOpenEntities, className }: ScopeModuleProps) {
  // Bars only when the counts differ; without the events read, the primary entity's
  // recorded count keeps its bar (the case's own count).
  const bars = !scope.uniform && scope.rows.some((r) => r.count !== null);
  // The caption opens the body, so the title row keeps its link at any width.
  const caption = scope.counted
    ? scope.uniform && scope.total > 1
      ? `Each value in all ${eventWords(scope.total)} read`
      : `${eventWords(scope.total)} read`
    : '';
  return (
    <SummaryModule
      id="scope"
      title="Scope"
      provenance="source"
      link={
        <SummaryLink onClick={onOpenEntities} testId="summary-link-entities">
          Entities
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/scope space-y-3">
        {caption ? (
          <p className="-mt-1 text-sm text-muted-foreground" data-testid="summary-scope-caption">
            <span data-summary-value="count">{caption}</span>
          </p>
        ) : null}
        {scope.flow ? <FlowView flow={scope.flow} reputation={scope.reputation} /> : null}
        {scope.rows.length ? (
          <div>
            {scope.flow ? <p className="mb-1.5 text-xs font-medium text-muted-foreground">Also named</p> : null}
            <ul className="space-y-2" data-testid="summary-scope-rows" data-bars={bars ? 'shown' : 'none'}>
              {scope.rows.map((row) => (
                <li
                  key={row.key}
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-x-4 gap-y-1 @[30rem]/scope:grid-cols-[minmax(0,1fr)_7rem]"
                  data-scope-role={row.role}
                  data-primary={row.primary ? '' : undefined}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
                    <ValueLine role={row.role} value={row.value} type={row.type} primary={row.primary} label={row.roleWords} />
                    <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pl-[22px] text-xs text-muted-foreground @[22rem]/scope:pl-0">
                      <span>{[row.roleWords, row.scope].filter(Boolean).join(' · ')}</span>
                      {row.primary && scope.reputation ? <ReputationMark reputation={scope.reputation} /> : null}
                    </p>
                  </div>
                  {bars ? (
                    // Under the value in a narrow module, beside it in a wide one.
                    <div className="min-w-0 pl-[22px] @[30rem]/scope:self-center @[30rem]/scope:pl-0">
                      <CountBar row={row} max={scope.max} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {scope.more > 0 && onOpenEntities ? (
          <button type="button" onClick={onOpenEntities} className={cn(QUIET_LINK, 'text-xs')} data-testid="summary-scope-more">
            <span data-summary-value="count">+{scope.more.toLocaleString('en-US')} more in Entities</span>
          </button>
        ) : null}
        {scope.note ? (
          <p className="text-xs text-muted-foreground" data-testid="summary-scope-note">
            {scope.note} Showing what the case recorded.
          </p>
        ) : null}
        {retention ? (
          <p className="text-xs text-muted-foreground" data-testid="summary-scope-retention">
            <ExplainTrigger
              explanation={explainMemberRetention({
                retained: retention.retained,
                total: retention.total,
                push: retention.push,
              })}
            >
              <span data-summary-value="count">{retention.text}</span>
            </ExplainTrigger>
            {retention.push ? ' Push sources keep their newest 500 events in memory, so older events of this case cannot be shown.' : null}
          </p>
        ) : null}
        <SrList
          label="Values the events name"
          items={scope.rows.map((r) => `${r.roleWords}: ${r.value}${r.count !== null ? `, ${eventWords(r.count)}` : ''}`)}
        />
      </div>
    </SummaryModule>
  );
}

export default ScopeModule;
