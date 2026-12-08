/**
 * The Summary's "Scope" module (Round 18; the Round 17 Detection's entity row before it):
 * who and what the case touches. One row per value: its type glyph, the value in a code
 * fence with Copy and Ask AI, its role words ("Primary · source IP", "Destination", "User")
 * with Internal or External, and a bar of how many of the case's events name it.
 *
 * With the lazy events read the rows are the distinct source IPs, users, hosts and
 * destinations of the events, counted, the primary entity first, at most six and "+N more"
 * on Evidence's Entities. Without it (no access, aged out, a push source, the source
 * unavailable) the rows are the primary entity and the recorded rule values, and one muted
 * line says why (critique 6.2).
 *
 * Each count bar is `role="img"` with its count in words. SECURITY (#9): every value is
 * UNTRUSTED source data, inside an InlineCode fence or a text node. Ask AI opens a NEW
 * Workspace chat, never this case's chat (#5). Read only (#3).
 */
import { Globe, ScrollText, Server, Target, User } from 'lucide-react';

import { cn } from '@/lib/cn';

import { InlineCode } from '@/soc/components/CodeBlock';

import { AskAi } from '../AskAi';
import { CopyChip } from '../shared';
import type { ScopeReading, ScopeRole, ScopeRow } from './scope-model';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

const ROLE_ICON: Record<ScopeRole, typeof Globe> = {
  source: Globe,
  destination: Target,
  user: User,
  host: Server,
  rule: ScrollText,
};

function CountBar({ row, max }: { row: ScopeRow; max: number }) {
  if (row.count === null) return <span className="w-20 shrink-0 @[24rem]/scope:w-28" aria-hidden />;
  const words = `${row.count.toLocaleString('en-US')} event${row.count === 1 ? '' : 's'}`;
  return (
    <div className="w-20 shrink-0 @[24rem]/scope:w-28">
      <div role="img" aria-label={`${words} name ${row.value}`} className="h-1.5 w-full overflow-hidden rounded-full bg-muted" data-testid="summary-scope-bar">
        <span
          aria-hidden
          className={cn('block h-full rounded-full', row.primary ? 'bg-primary' : 'bg-info')}
          style={{ width: `${max > 0 ? Math.max(4, (row.count / max) * 100) : 0}%` }}
        />
      </div>
      <p className="mt-0.5 text-right text-2xs tabular-nums text-muted-foreground" data-summary-value="count">
        {words}
      </p>
    </div>
  );
}

export interface ScopeModuleProps {
  scope: ScopeReading;
  onOpenEntities?: () => void;
  className?: string;
}

export function ScopeModule({ scope, onOpenEntities, className }: ScopeModuleProps) {
  return (
    <SummaryModule
      id="scope"
      title="Scope"
      provenance="source"
      caption={
        scope.counted ? (
          <span data-summary-value="count">
            {scope.total.toLocaleString('en-US')} event{scope.total === 1 ? '' : 's'} read
          </span>
        ) : undefined
      }
      link={
        <SummaryLink onClick={onOpenEntities} testId="summary-link-entities">
          Entities
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/scope">
        <ul className="grid gap-x-8 gap-y-2.5 @[44rem]/scope:grid-cols-2" data-testid="summary-scope-rows">
          {scope.rows.map((row) => {
            const Icon = ROLE_ICON[row.role];
            return (
              <li key={row.key} className="group/ask flex min-w-0 items-center gap-2.5" data-scope-role={row.role} data-primary={row.primary ? '' : undefined}>
                <Icon className={cn('size-4 shrink-0', row.primary ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
                <div className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1">
                    {/* UNTRUSTED value: inside an InlineCode fence, cut with the whole value in its title. */}
                    <InlineCode className="min-w-0 truncate break-normal text-xs" title={row.value} data-summary-value="quoted">
                      {row.value}
                    </InlineCode>
                    <CopyChip value={row.value} label={`Copy ${row.roleWords.toLowerCase()}`} compact />
                    {row.type ? <AskAi type={row.type} value={row.value} /> : null}
                  </span>
                  <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
                    {[row.roleWords, row.scope].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <CountBar row={row} max={scope.max} />
              </li>
            );
          })}
        </ul>
        {scope.more > 0 && onOpenEntities ? (
          <button type="button" onClick={onOpenEntities} className={cn(QUIET_LINK, 'mt-2 text-xs')} data-testid="summary-scope-more">
            <span data-summary-value="count">+{scope.more.toLocaleString('en-US')} more in Entities</span>
          </button>
        ) : null}
        {scope.note ? (
          <p className="mt-3 text-xs text-muted-foreground" data-testid="summary-scope-note">
            {scope.note} Showing what the case recorded.
          </p>
        ) : null}
      </div>
    </SummaryModule>
  );
}

export default ScopeModule;
