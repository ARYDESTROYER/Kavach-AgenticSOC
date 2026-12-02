/**
 * The Summary's "Decision" module (Round 17; the Brief's Decision lane before it): what
 * settled the case, from the code or the person who did it, never the model (#3).
 *
 * The decision line and the auto-close reading sit in ONE explain trigger (the hover line
 * and the click panel of `DecisionExplain`), so the bar the reading names ("the 0.85
 * auto-close confidence bar") is explained where it is shown. The authority sentence is
 * said once, at the module's foot. "View record" opens the Decision record beside the case
 * (the policy inputs word for word and the automation applied after the decision); a count
 * of the automation rides on the button.
 *
 * The verdict, confidence, risk, status and owner are the header's and never appear here
 * (the one-home rule); the model's reading is the AI summary's (G17).
 *
 * SECURITY (#9): the decision line is our own words; a person's name is a text node. Read
 * only: nothing here decides or changes the case.
 */
import * as React from 'react';
import { Lock } from 'lucide-react';

import type { Case, CaseRationale } from '@/lib/types';


import { DecisionExplain } from '../explain/DecisionExplain';
import type { FpPolicy } from '../shared';
import { decisionSummary } from './model';
import { QUIET_LINK, SummaryModule } from './SummaryModule';

/** "View record", with the automation count when automation ran ("View record · 1 automation"). */
export function viewRecordLabel(automationCount: number): string {
  return automationCount > 0
    ? `View record · ${automationCount.toLocaleString()} automation${automationCount === 1 ? '' : 's'}`
    : 'View record';
}

export interface DecisionModuleProps {
  c: Case;
  rationale: CaseRationale | null;
  /** The auto-close entry for the case's verdict (B27); null or absent when not known. */
  policy?: FpPolicy;
  /** Open the Decision record sheet; the opener gets focus back when it closes. */
  onOpenRecord?: (opener: HTMLElement | null) => void;
  className?: string;
}

export function DecisionModule({ c, rationale, policy, onOpenRecord, className }: DecisionModuleProps) {
  const d = decisionSummary(c, rationale, policy);
  const automationCount = Array.isArray(c.automation_actions) ? c.automation_actions.length : 0;
  const undecided = d.decidedBy === 'none';
  const label = viewRecordLabel(automationCount);

  return (
    <SummaryModule id="decision" title={d.title} provenance={d.kind} className={className}>
      <div
        className="flex min-h-0 flex-1 flex-col gap-3"
        data-testid="summary-decision-body"
        data-decided-by={d.decidedBy}
        data-state={undecided ? 'no-data' : undefined}
      >
        {undecided ? (
          <p className="text-sm text-muted-foreground" data-testid="decision-pending">
            {d.line}
          </p>
        ) : d.line || d.autoClose ? (
          <DecisionExplain caseRecord={c}>
            <span className="block space-y-1.5">
              {d.line ? (
                <span data-testid="decision-line" className="block text-base font-medium text-foreground">
                  {d.line}
                </span>
              ) : null}
              {d.autoClose ? (
                <span data-testid="decision-auto-close" className="block text-sm text-muted-foreground">
                  {d.autoClose}
                </span>
              ) : null}
            </span>
          </DecisionExplain>
        ) : null}
        {d.authority || (!undecided && onOpenRecord) ? (
          <div className="mt-auto space-y-2 pt-1">
            {d.authority ? (
              <p data-testid="decision-authority" className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span>{d.authority}</span>
              </p>
            ) : null}
            {/* The sheet's link sits at the module's foot, as the Timeline's does; the title
                row links only to tabs. */}
            {!undecided && onOpenRecord ? (
              <button
                type="button"
                aria-haspopup="dialog"
                data-testid="summary-view-record"
                onClick={(event: React.MouseEvent<HTMLButtonElement>) => onOpenRecord(event.currentTarget)}
                className={QUIET_LINK}
              >
                {/* The automation count is a raw count of recorded actions. */}
                <span data-summary-value={automationCount > 0 ? 'count' : undefined}>{label}</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </SummaryModule>
  );
}

export default DecisionModule;
