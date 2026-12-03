/**
 * CaseDetail: the Summary tab, id `overview` (Round 17; the Round 16 Brief and the Round 15
 * Overview before it). The operator asked for a calm, premium overview in the manner of
 * Microsoft Sentinel's incident Overview and Cortex XSIAM's case overview: one headline,
 * then a small grid of modules on panels, each with the same frame and one quiet link to
 * the tab that holds all of it. Details are shelved in the other tabs and in two sheets.
 *
 * Top to bottom, in one fixed DOM order (reading, tab and screen reader order agree):
 *
 *   NOTICES       a pending auto-close review sample and an investigation error, when
 *                 present, full width and outside the grid;
 *   AI SUMMARY    the hero: the model's reading (G17) and the recommended action;
 *   NEXT STEP     the runbook's next required step on an open case;
 *   DECISION      what settled the case, by the code or a person; "View record" opens the
 *                 Decision record (policy inputs and automation) beside the case;
 *   DETECTION     the trigger sentence, the primary entity and the events;
 *   CONTEXT       the MITRE techniques and the related cases, when any;
 *   TIMELINE      the case's story in five rows; "How this case was built" opens beside it.
 *
 * The grid follows the case pane, never the viewport (`@container/summary`): one column
 * below 36rem, two from 36rem, three from 64rem; the hero and the next step take a whole
 * row and the last module of an unfinished row fills it (`summarySpans`). A module with no
 * data does not render.
 *
 * One home per fact: the Summary never restates the header's meta strip (severity, status
 * or outcome, risk, AI verdict and confidence, owner, SLA). It makes no request of its own:
 * MITRE names come on the triage read the header makes; the trace and the stages load only
 * when their sheets open.
 *
 * SECURITY (#9): every case-derived value renders as a text node or inside InlineCode. #3:
 * read only; it never decides or mutates the case.
 */
import * as React from 'react';
import { AlertTriangle, ClipboardCheck } from 'lucide-react';

import type { Case, CaseRationale, InvestigationView } from '@/lib/types';
import type { RunbookRun } from '@/lib/types-runbooks';

import { Alert, AlertDescription, AlertTitle } from '@/ui/alert';

import { isTerminalStatus } from '@/soc/components/outcome';
import type { CaseTab } from '@/soc/case-tabs';

import { REVIEW_BAND_TEXT } from '../review/review-plan';
import { CASE_MANAGER_PANEL_PADDING, type FpPolicy } from '../shared';
import type { TriageMitre } from '../triageReads';
import { AiSummaryModule } from './AiSummaryModule';
import { ContextModule, hasContext } from './ContextModule';
import { DecisionModule } from './DecisionModule';
import { DetectionModule, hasDetection } from './DetectionModule';
import { summaryModules, summarySpans } from './model';
import { hasNextStep, NextStepModule } from './NextStepModule';
import { hasTimeline, TimelineModule } from './TimelineModule';

export interface SummaryPanelProps {
  c: Case;
  /** The latest run's rationale: the AI summary leads with the model's reasoning. */
  rationale?: CaseRationale | null;
  /** Open another tab of the case (a module's link). */
  onOpenTab?: (tab: CaseTab) => void;
  /** Open a tab on one of its sections (Evidence's Entities, Threat context, Related cases). */
  onOpenSection?: (tab: CaseTab, section: string) => void;
  /** A pending auto-close review sample: the Summary's first notice says why it is here. */
  reviewPending?: boolean;
  /** The runbook run whose next step the Summary shows (an open case with a run). */
  runbookRun?: RunbookRun | null;
  /** Open the Response tab, on a step when one is named. */
  onOpenRunbook?: (stepId: string | null) => void;
  /** The auto-close entry for the case's verdict (B27). */
  policy?: FpPolicy;
  /** The triage read's MITRE techniques (Round 17); null until it arrives. */
  triageMitre?: TriageMitre | null;
  /** The AI run queued or running on the case, if any. */
  aiRun?: InvestigationView | null;
  /** Open the Decision record beside the case; the opener gets focus back. */
  onOpenDecisionRecord?: (opener: HTMLElement | null) => void;
  /** Open "How this case was built" beside the case; the opener gets focus back. */
  onOpenBuildStory?: (opener: HTMLElement | null) => void;
}

/** The related cases correlation linked to this one (never itself). */
export function relatedCaseCount(c: Case): number {
  const ids = Array.isArray(c.related_case_ids) ? c.related_case_ids : [];
  return ids.filter((rid): rid is string => typeof rid === 'string' && Boolean(rid) && rid !== c.case_id).length;
}

export const SummaryPanel: React.FC<SummaryPanelProps> = ({
  c,
  rationale = null,
  onOpenTab,
  onOpenSection,
  reviewPending = false,
  runbookRun = null,
  onOpenRunbook,
  policy,
  triageMitre = null,
  aiRun = null,
  onOpenDecisionRecord,
  onOpenBuildStory,
}) => {
  const terminal = isTerminalStatus(c.status);
  const run = runbookRun && !terminal && onOpenRunbook && hasNextStep(runbookRun) ? runbookRun : null;
  const related = relatedCaseCount(c);
  const modules = summaryModules({
    nextStep: Boolean(run),
    detection: hasDetection(c),
    context: hasContext(triageMitre, related),
    timeline: hasTimeline(c),
  });
  const spans = summarySpans(modules);
  const open = (tab: CaseTab) => (onOpenTab ? () => onOpenTab(tab) : undefined);
  const section = (tab: CaseTab, name: string) => (onOpenSection ? () => onOpenSection(tab, name) : undefined);

  return (
    <div className={CASE_MANAGER_PANEL_PADDING} data-case-panel="summary" data-presentation="case-manager">
      <div className="@container/summary space-y-4" data-testid="case-tab-first">
        {reviewPending ? (
          <p
            className="flex items-start gap-2 rounded-lg px-1 text-sm text-foreground"
            role="note"
            data-testid="summary-review-note"
          >
            <ClipboardCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0">{REVIEW_BAND_TEXT}</span>
          </p>
        ) : null}

        {c.error ? (
          <Alert variant="destructive" data-testid="summary-error">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Investigation error</AlertTitle>
            {/* UNTRUSTED: plain text. */}
            <AlertDescription className="whitespace-pre-wrap">{c.error}</AlertDescription>
          </Alert>
        ) : null}

        <div
          className="grid grid-cols-1 gap-4 @[36rem]/summary:grid-cols-2 @[64rem]/summary:grid-cols-3 @[64rem]/summary:gap-5"
          data-testid="summary-grid"
        >
          {modules.map((id) => {
            switch (id) {
              case 'ai-summary':
                return (
                  <AiSummaryModule
                    key={id}
                    c={c}
                    rationale={rationale}
                    aiRun={aiRun}
                    onOpenInvestigation={open('investigation')}
                    className={spans[id]}
                  />
                );
              case 'next-step':
                return run && onOpenRunbook ? (
                  <NextStepModule key={id} run={run} onOpenStep={(stepId) => onOpenRunbook(stepId)} className={spans[id]} />
                ) : null;
              case 'decision':
                return (
                  <DecisionModule
                    key={id}
                    c={c}
                    rationale={rationale}
                    policy={policy}
                    onOpenRecord={onOpenDecisionRecord}
                    className={spans[id]}
                  />
                );
              case 'detection':
                return (
                  <DetectionModule
                    key={id}
                    c={c}
                    onOpenEvidence={open('evidence')}
                    onOpenEntities={section('evidence', 'entities')}
                    className={spans[id]}
                  />
                );
              case 'context':
                return (
                  <ContextModule
                    key={id}
                    mitre={triageMitre}
                    relatedCount={related}
                    onOpenThreatContext={section('evidence', 'threat-context')}
                    onOpenRelated={section('evidence', 'related-cases')}
                    className={spans[id]}
                  />
                );
              case 'timeline':
                return (
                  <TimelineModule
                    key={id}
                    c={c}
                    onOpenActivity={open('collab')}
                    onOpenBuildStory={onOpenBuildStory}
                    className={spans[id]}
                  />
                );
              default:
                return null;
            }
          })}
        </div>
      </div>
    </div>
  );
};

export default SummaryPanel;
