/**
 * `case_list` block (BLOCKS.md `case_list`): one row per case on the block's panel, divided
 * by hairlines with no box of their own (Round 20 CHATUI D6, D38, review X4: no inner frame
 * inside the panel, no bordered chip per row). A row is the case as a router link to the
 * exact case (its number in mono, then its title, with a lazy `CaseHoverCard` preview once a
 * pointer arrives), then, in the table cells' grammar, the severity word, the status as its
 * glyph and words (`CaseStatus`), the verdict in words, the risk as a number with a small
 * band bar, and the age. The internal id is only a tooltip (Round 13, SPEC-chat T14).
 * From 34rem of the list a row with a case number is one line: the title after the number
 * is cut at the end (the hover card and the accessible name keep it whole), so the row is
 * the placeholder's height and a long title never moves the answer below it as the block
 * resolves (M10). A row without a number wraps instead: its short id follows the title and
 * is what tells two rows with one title apart (Round 13 T14). Narrower, every title wraps
 * and the facts drop under it.
 * Titles are case-store text and may carry log-derived words, so they stay plain text (G7).
 */
import { cn } from '@/lib/cn';
import { CaseStatus } from '@/soc/components/badges';
import { verdictLabel } from '@/soc/components/semantic-labels';
import { SeverityWord } from '@/soc/components/SeverityWord';
import { TimeText } from '@/soc/components/TimeText';

import { CaseHoverArm, CaseLink, CaseRefText } from '../context';
import type { CaseListBlock } from '../schema';
import { RiskCell } from './TableView';

export function CaseListView({ block }: { block: CaseListBlock }) {
  if (!block.items.length) return <p className="text-sm text-muted-foreground">No cases matched.</p>;
  return (
    <CaseHoverArm>
      <ul className="@container/caselist divide-y divide-border" data-testid="block-case-list">
        {block.items.map((it, i) => (
          <li key={`${it.case_id}-${i}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5" data-testid="case-list-row">
            <div className="min-w-0 flex-1">
              {/* The number reads as the primary mono link (D38); the title follows it. */}
              <CaseLink
                facts={it}
                className={cn(
                  'block break-words text-sm [&_[data-case-ref=number]]:text-primary [&_[data-case-ref=title]]:text-foreground',
                  it.case_number?.trim() && '@[34rem]/caselist:truncate',
                )}
              >
                <CaseRefText facts={it} />
              </CaseLink>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              {it.severity ? <SeverityWord severity={it.severity} /> : null}
              {it.status ? <CaseStatus status={it.status} size="sm" /> : null}
              {it.verdict ? (
                <span className="whitespace-nowrap text-muted-foreground" data-case-verdict={it.verdict}>
                  {verdictLabel(it.verdict)}
                </span>
              ) : null}
              {typeof it.risk === 'number' ? (
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className="sr-only">Risk </span>
                  <RiskCell score={it.risk} />
                </span>
              ) : null}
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
