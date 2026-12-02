/**
 * The Summary's headline module, "AI summary" (Round 17, the hero): the model's own
 * reading of the case in at most three sentences (G17: never the code's decision text),
 * clamped to five lines at 16px, the only large text on the Summary, then the recommended
 * action while the case is open: under the reading, or beside it when the hero is wide.
 *
 * A case the AI did not assess says so, untagged, with its system summary in muted text. A
 * queued or running AI investigation adds one muted line in the words the queue and the
 * header use ("AI investigation running"), and says the reading shown is from the last
 * completed run; the header's chip announces the run, so nothing here is a live region.
 *
 * SECURITY (#9): the reading, the recommendation and the system summary are UNTRUSTED
 * model or case text, rendered as plain text nodes. Read only (#3).
 */
import type { Case, CaseRationale, InvestigationView } from '@/lib/types';

import { cn } from '@/lib/cn';

import { isTerminalStatus } from '@/soc/components/outcome';
import { aiRunAccessibleText } from '@/soc/investigations/aiRunText';

import { aiAssessed, aiAssessmentText } from '../caseFacts';
import { leadSentences, normalizeSentence } from './model';
import { SummaryLink, SummaryModule } from './SummaryModule';

/** The recommendation's label, the same words as the AI investigation tab's. */
export const RECOMMENDED_ACTION_LABEL = 'Recommended action';

/** The muted line under the title while an AI run is queued or running. */
export function aiRunLine(run: InvestigationView | null | undefined, assessed: boolean): string | null {
  const words = aiRunAccessibleText(run ?? null);
  if (!words) return null;
  return `${words}. ${assessed ? 'This summary is from the last completed run.' : 'Its reading appears here when it completes.'}`;
}

export interface AiSummaryModuleProps {
  c: Case;
  rationale: CaseRationale | null;
  aiRun?: InvestigationView | null;
  onOpenInvestigation?: () => void;
  className?: string;
}

export function AiSummaryModule({ c, rationale, aiRun = null, onOpenInvestigation, className }: AiSummaryModuleProps) {
  const terminal = isTerminalStatus(c.status);
  const assessed = aiAssessed(c);
  const lead = leadSentences(aiAssessmentText(c, rationale));
  const recommended = (c.recommended_action || '').trim();
  // The summary and the recommendation sometimes say the same thing: it shows once.
  const sameAsLead = Boolean(recommended) && Boolean(lead) && normalizeSentence(recommended) === normalizeSentence(lead);
  const systemSummary = assessed ? '' : leadSentences(c.summary);
  const runLine = aiRunLine(aiRun, assessed);

  const showRecommended = assessed && !terminal && Boolean(recommended) && !sameAsLead;

  return (
    <SummaryModule
      id="ai-summary"
      // A case the AI did not assess carries no AI words and no AI tag (G17).
      title={assessed ? 'AI summary' : 'Summary'}
      provenance={assessed ? 'ai' : null}
      link={
        <SummaryLink onClick={onOpenInvestigation} shortcut="Alt+3" testId="summary-link-investigation">
          AI investigation
        </SummaryLink>
      }
      className={className}
    >
      {/* The hero's own width decides its layout: across a wide pane the recommended action
          sits beside the reading; otherwise under it. */}
      <div className="@container/hero">
        <div
          className={cn(
            'grid gap-4',
            showRecommended && '@[52rem]/hero:grid-cols-[minmax(0,1fr)_minmax(14rem,20rem)] @[52rem]/hero:gap-8',
          )}
        >
          <div className="min-w-0">
            {runLine ? (
              <p className="-mt-1 mb-2 text-xs text-muted-foreground" data-testid="summary-ai-run">
                {runLine}
              </p>
            ) : null}

            {assessed ? (
              <p
                data-testid="summary-ai-text"
                data-summary-value="quoted"
                className={cn(
                  // The page's one headline: the only large text on the Summary (D5). A
                  // phone-width pane holds about 28 characters a line, so it allows more
                  // lines before the clamp, and three sentences still read whole there.
                  'line-clamp-[8] max-w-[42rem] text-lg @[30rem]/hero:line-clamp-5',
                  lead ? 'font-medium text-foreground' : 'text-muted-foreground',
                )}
                title={lead || undefined}
              >
                {/* UNTRUSTED model text: plain text. */}
                {lead || 'The AI has not written a summary for this case.'}
              </p>
            ) : (
              <div className="space-y-1.5" data-state="unavailable" data-testid="summary-ai-text">
                <p className="text-lg text-foreground">
                  {terminal ? 'The AI did not assess this case.' : 'The AI has not assessed this case yet.'}
                </p>
                {systemSummary ? (
                  <p className="line-clamp-3 max-w-[42rem] text-sm text-muted-foreground" data-summary-value="quoted">
                    {/* UNTRUSTED system summary: plain text. */}
                    {systemSummary}
                  </p>
                ) : null}
              </div>
            )}
          </div>

          {showRecommended ? (
            <div
              className={cn(
                'grid gap-1 border-t border-border/60 pt-3',
                '@[36rem]/hero:grid-cols-[9.5rem_minmax(0,1fr)] @[36rem]/hero:gap-4',
                '@[52rem]/hero:grid-cols-1 @[52rem]/hero:content-start @[52rem]/hero:gap-1 @[52rem]/hero:border-l @[52rem]/hero:border-t-0 @[52rem]/hero:pl-6 @[52rem]/hero:pt-0',
              )}
              data-testid="summary-recommended"
            >
              <p className="text-sm font-medium text-muted-foreground">{RECOMMENDED_ACTION_LABEL}</p>
              {/* UNTRUSTED recommendation: plain text. */}
              <p className="line-clamp-3 max-w-[42rem] text-base text-foreground" title={recommended} data-summary-value="quoted">
                {recommended}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </SummaryModule>
  );
}

export default AiSummaryModule;
