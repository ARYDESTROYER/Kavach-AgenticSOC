/**
 * CaseDetail: the Summary tab, id `overview` (Round 17; redrawn in Round 18 as a visual
 * incident overview). The operator said the Round 17 Summary "is just text": it held no
 * data graphic and half of a wide pane was empty. Round 18 draws it in the manner of
 * Microsoft Sentinel, Defender XDR, Cortex XSIAM and CrowdStrike Falcon: a band of three
 * instruments, the AI's reading as the one block of prose, and one data graphic in every
 * other module, on recorded data only.
 *
 * Top to bottom, in one fixed DOM order (reading, tab and screen reader order agree):
 *
 *   NOTICES       a pending auto-close review sample and an investigation error, when
 *                 present, full width and outside the grid;
 *   SITUATION     the verdict and confidence against the auto-close bar of today's policy
 *                 (and who settled the case), the risk composition, the SLA clock (D5);
 *   AI SUMMARY    the model's reading (G17), the recommended action, the logs it queried and
 *                 its key findings;
 *   RESPONSE      the runbook run as a phase strip, and its next step on an open case;
 *   ATTACK CHAIN  the MITRE techniques on the tactics in kill-chain order;
 *   ACTIVITY      the detection window and the case clock, two lanes with their own scales;
 *   SCOPE         the values the case's events name, with counts;
 *   RELATED       the related cases (the triage read) and the campaign.
 *
 * The grid follows the case pane, never the viewport (`@container/summary`): one column
 * below 36rem, two from 36rem, three from 64rem; rows are packed so none has a hole
 * (`summarySpans`): the AI summary beside the Response, the Attack chain across the row,
 * the Activity beside the Scope. A module with nothing to draw does not render.
 *
 * One home per fact, amended (D1): the header keeps the current values as chips; the
 * Summary draws the instrument behind them. Its one read of its own is the case's events,
 * after first paint, for a viewer who holds `sources:read` (D2, `useSummaryEvents`); it
 * never reads the threat context (enrichment). MITRE names and related cases ride on the
 * triage read; the trace and the stages load only when their sheets open.
 *
 * SECURITY (#9): every case-derived value renders as a text node or inside InlineCode. #3:
 * read only; it never decides or mutates the case.
 */
import * as React from 'react';
import { AlertTriangle, ClipboardCheck } from 'lucide-react';

import type { AssetRangeReading, SlaReadingWire } from '@/lib/explain/builders';
import type { Case, CaseRationale, InvestigationView, TriageRelatedCase } from '@/lib/types';
import type { RunbookRun } from '@/lib/types-runbooks';

import { Alert, AlertDescription, AlertTitle } from '@/ui/alert';

import { isTerminalStatus } from '@/soc/components/outcome';
import type { CaseTab } from '@/soc/case-tabs';
import type { Campaign } from '@/soc/pages/Campaigns.api';
import type { TriageChips } from '@/soc/pages/CaseDetail.api';

import { REVIEW_BAND_TEXT } from '../review/review-plan';
import { CASE_MANAGER_PANEL_PADDING, type FpPolicy } from '../shared';
import { caseEventCount } from '../SignalProfile';
import type { TriageMitre } from '../triageReads';
import { ActivityModule, hasActivity } from './ActivityModule';
import { AiSummaryModule } from './AiSummaryModule';
import { AttackChainModule } from './AttackChainModule';
import { chainReading } from './chain-model';
import { summaryModules, summarySpans } from './model';
import { useMinuteNow } from './parts';
import { relatedReading } from './related-model';
import { RelatedModule } from './RelatedModule';
import { ResponseModule } from './ResponseModule';
import { scopeReading, scopeRetention } from './scope-model';
import { ScopeModule } from './ScopeModule';
import { SituationBand } from './SituationBand';
import { useSummaryEvents } from './useSummaryEvents';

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
  /** The runbook run the Response module draws. */
  runbookRun?: RunbookRun | null;
  /** Open the Response tab, on a step when one is named. */
  onOpenRunbook?: (stepId: string | null) => void;
  /** The auto-close entry for the case's verdict (B27): today's policy. */
  policy?: FpPolicy;
  /** The triage read's MITRE techniques (Round 17); null until it arrives. */
  triageMitre?: TriageMitre | null;
  /** The triage read's related cases (Round 18); null until it arrives. */
  triageRelated?: TriageRelatedCase[] | null;
  /** The triage chips (the risk factors behind the composition). */
  triage?: TriageChips | null;
  /** The server's SLA reading (the triage read). */
  serverSla?: SlaReadingWire | null;
  /** Today's internal network range that holds the entity (`settings:read` only). */
  assetRange?: AssetRangeReading | null;
  /** The campaign the case belongs to, if any. */
  campaign?: Campaign | null;
  /** The AI run queued or running on the case, if any. */
  aiRun?: InvestigationView | null;
  /** The viewer holds `sources:read`: the Summary may read the case's events (D2). */
  canReadEvents?: boolean;
  /** Open Evidence narrowed to a finding's cited events. */
  onShowEvents?: (eventIds: string[]) => void;
  /** Open another case (a related case). */
  onOpenCase?: (caseId: string) => void;
  /** Open the campaigns page. */
  onOpenCampaign?: () => void;
  /** Open the Decision record beside the case; the opener gets focus back. */
  onOpenDecisionRecord?: (opener: HTMLElement | null) => void;
  /** Open "How this case was built" beside the case; the opener gets focus back. */
  onOpenBuildStory?: (opener: HTMLElement | null) => void;
  /** Round 19 (EVR, X12): open the case facts inspector (an Event activity case's waiting card and tools). */
  onOpenFacts?: () => void;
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
  triageRelated = null,
  triage = null,
  serverSla = null,
  assetRange = null,
  campaign = null,
  aiRun = null,
  canReadEvents = false,
  onShowEvents,
  onOpenCase,
  onOpenCampaign,
  onOpenDecisionRecord,
  onOpenBuildStory,
  onOpenFacts,
}) => {
  const terminal = isTerminalStatus(c.status);
  const now = useMinuteNow();
  const events = useSummaryEvents(c.case_id, canReadEvents, caseEventCount(c));
  const chain = chainReading(triageMitre);
  const scope = scopeReading(c, events);
  const related = relatedReading(c, triageRelated);
  const run = runbookRun && runbookRun.snapshot?.steps?.length ? runbookRun : null;
  const modules = summaryModules({
    response: Boolean(run),
    attackChain: chain.form,
    activity: hasActivity(c),
    // A flow alone is a Scope: events that name only a source and a destination put every
    // value in the flow and leave no rows.
    scope: scope.rows.length > 0 || Boolean(scope.flow),
    related: related.items.length > 0 || Boolean(campaign),
  });
  // A Scope without a flow (no events read) is short: it pairs with the Related cases.
  // While the read is under way the layout assumes it will draw (the common case), so the
  // grid does not move when the events arrive.
  const scopeShort = events.status !== 'loading' && !scope.flow && scope.rows.length <= 3;
  const spans = summarySpans(modules, { scopeShort });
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
              case 'situation':
                return (
                  <SituationBand
                    key={id}
                    c={c}
                    rationale={rationale}
                    policy={policy}
                    triage={triage}
                    serverSla={serverSla}
                    assetRange={assetRange}
                    aiRun={aiRun}
                    onOpenDecisionRecord={onOpenDecisionRecord}
                    onOpenFacts={onOpenFacts}
                    className={spans[id]}
                  />
                );
              case 'ai-summary':
                return (
                  <AiSummaryModule
                    key={id}
                    c={c}
                    rationale={rationale}
                    aiRun={aiRun}
                    onOpenInvestigation={open('investigation')}
                    onShowEvents={onShowEvents}
                    className={spans[id]}
                  />
                );
              case 'response':
                return run ? (
                  <ResponseModule key={id} run={run} open={!terminal} onOpenStep={onOpenRunbook} className={spans[id]} />
                ) : null;
              case 'attack-chain':
                return (
                  <AttackChainModule
                    key={id}
                    chain={chain}
                    onOpenThreatContext={section('evidence', 'threat-context')}
                    className={spans[id]}
                  />
                );
              case 'activity':
                return (
                  <ActivityModule
                    key={id}
                    c={c}
                    events={events}
                    now={now}
                    sla={serverSla}
                    onOpenActivity={open('collab')}
                    onOpenBuildStory={onOpenBuildStory}
                    className={spans[id]}
                  />
                );
              case 'scope':
                return (
                  <ScopeModule
                    key={id}
                    scope={scope}
                    retention={scopeRetention(c, events)}
                    onOpenEntities={section('evidence', 'entities')}
                    className={spans[id]}
                  />
                );
              case 'related':
                return (
                  <RelatedModule
                    key={id}
                    related={related}
                    campaign={campaign}
                    onOpenCase={onOpenCase}
                    onOpenCampaign={onOpenCampaign}
                    // Evidence's Related cases lists every case this module counts; with
                    // only a campaign there is none to open (the campaign has its link).
                    onOpenRelated={related.total ? section('evidence', 'related-cases') : undefined}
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
