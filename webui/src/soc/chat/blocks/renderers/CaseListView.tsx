/**
 * `case_list` block (BLOCKS.md `case_list`): compact rows — the case's display number
 * (mono) and title as a router link to the exact case (with a lazy `CaseHoverCard`
 * preview once a pointer arrives), then severity / verdict / status badges, risk and age.
 * The internal id is only a tooltip (Round 13, SPEC-chat T14). Titles are case-store text
 * and may carry log-derived words, so they stay plain text (G7).
 */
import { CaseStatus, RiskBadge, VerdictBadge } from '@/soc/components/badges';
import { SeverityWord } from '@/soc/components/SeverityWord';

import { CaseHoverArm, CaseLink, CaseRefText } from '../context';
import type { CaseListBlock } from '../schema';
import { TimeText } from '@/soc/components/TimeText';

export function CaseListView({ block }: { block: CaseListBlock }) {
  if (!block.items.length) return <p className="text-sm text-muted-foreground">No cases matched.</p>;
  return (
    <CaseHoverArm>
      <ul className="divide-y divide-border/70 rounded-md border border-border/70" data-testid="block-case-list">
        {block.items.map((it, i) => (
          <li key={`${it.case_id}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
            <div className="min-w-0 flex-1">
              <CaseLink facts={it} className="block break-words text-sm font-medium">
                <CaseRefText facts={it} />
              </CaseLink>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {it.severity ? <SeverityWord severity={it.severity} /> : null}
              {it.verdict ? <VerdictBadge verdict={it.verdict} /> : null}
              {it.status ? <CaseStatus status={it.status} size="sm" /> : null}
              {typeof it.risk === 'number' ? <RiskBadge score={it.risk} /> : null}
              {it.created_at ? (
                <TimeText kind="relative" value={it.created_at} className="whitespace-nowrap text-2xs text-muted-foreground" />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </CaseHoverArm>
  );
}
