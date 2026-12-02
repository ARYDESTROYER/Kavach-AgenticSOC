/**
 * The Summary's "Detection" module (Round 17): what the source said, in short. One lead
 * line says how the detection fired, from the trigger's structured fields ("Every
 * occurrence is investigated · severity 90", "At least 5 events in 2 minutes · severity
 * 75"), then two rows: the primary Entity (its type, value and scope, with Copy and Ask
 * AI) and the Events (a raw count and two recorded times). Across a wide pane the two rows
 * sit side by side.
 *
 * The rule and the source are not repeated here (orchestrator D1): the rule is in the case
 * title, and both are the inspector's Source and entity section and on Evidence, which also
 * keeps the stored trigger sentence word for word. A trigger recorded before the structured
 * fields existed reads as its stored sentence.
 *
 * SECURITY (#9): an older trigger sentence and the entity are UNTRUSTED source data,
 * rendered as a text node and inside an InlineCode fence. Read only (#3).
 */
import { ArrowRight } from 'lucide-react';

import type { Case } from '@/lib/types';

import { InlineCode } from '@/soc/components/CodeBlock';

import { AskAi } from '../AskAi';
import { CopyChip } from '../shared';
import { detectionFacts, detectionLead } from './model';
import { SummaryLink, SummaryModule } from './SummaryModule';

/** Whether the Detection module has something to show. */
export function hasDetection(c: Case): boolean {
  const facts = detectionFacts(c);
  return Boolean(detectionLead(c) || facts.entity || facts.events);
}

export interface DetectionModuleProps {
  c: Case;
  /** Open the Evidence tab (Alt+2). */
  onOpenEvidence?: () => void;
  /** Open Evidence on its Entities section. */
  onOpenEntities?: () => void;
  className?: string;
}

export function DetectionModule({ c, onOpenEvidence, onOpenEntities, className }: DetectionModuleProps) {
  const lead = detectionLead(c);
  const { entity, events } = detectionFacts(c);
  const eventsText = events ? [events.countText, events.span].filter(Boolean).join(', ') : '';

  return (
    <SummaryModule
      id="detection"
      title="Detection"
      provenance="source"
      link={
        <SummaryLink onClick={onOpenEvidence} shortcut="Alt+2" testId="summary-link-evidence">
          Evidence
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/detection">
        {/* No lead line when the detection recorded none: the rows say the rest. */}
        {lead ? (
          <p
            className="line-clamp-3 text-base text-foreground [overflow-wrap:anywhere]"
            title={lead}
            data-testid="summary-trigger"
            data-summary-value="quoted"
          >
            {/* Our own words from the trigger's fields, or an older stored sentence
                (UNTRUSTED): plain text. */}
            {lead}
          </p>
        ) : null}

        {entity || eventsText ? (
          <dl
            className={`${lead ? 'mt-4 ' : ''}grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2.5 text-sm @[34rem]/detection:grid-cols-[4.5rem_minmax(0,1fr)_4.5rem_minmax(0,1fr)] @[34rem]/detection:gap-x-4`}
            data-testid="summary-detection-rows"
          >
            {entity ? (
              <>
                <dt>
                  {onOpenEntities ? (
                    <button
                      type="button"
                      onClick={onOpenEntities}
                      aria-label="Entity, open Entities on Evidence"
                      data-testid="summary-entity-link"
                      className="inline-flex min-h-6 items-center gap-1 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Entity
                      <ArrowRight className="size-3" aria-hidden />
                    </button>
                  ) : (
                    <span className="text-muted-foreground">Entity</span>
                  )}
                </dt>
                <dd className="group/ask min-w-0" data-testid="summary-entity">
                  <span className="flex min-w-0 items-center gap-1">
                    {/* UNTRUSTED entity value: inside an InlineCode fence, cut with the whole
                        value in its title. */}
                    <InlineCode className="min-w-0 truncate break-normal text-xs" title={entity.value} data-summary-value="quoted">
                      {entity.value}
                    </InlineCode>
                    <CopyChip value={entity.value} label="Copy entity" compact />
                    {/* A NEW Workspace chat, never this case's chat (#5). */}
                    <AskAi type={entity.type || null} value={entity.value} />
                  </span>
                  {entity.typeLabel || entity.scope ? (
                    <span className="mt-0.5 block text-xs text-muted-foreground" data-testid="summary-entity-scope">
                      {[entity.typeLabel, entity.scope].filter(Boolean).join(' · ')}
                    </span>
                  ) : null}
                </dd>
              </>
            ) : null}
            {eventsText ? (
              <>
                <dt className="text-muted-foreground">Events</dt>
                <dd className="min-w-0 tabular-nums text-foreground" data-testid="summary-events" data-summary-value="count">
                  {eventsText}
                </dd>
              </>
            ) : null}
          </dl>
        ) : null}
      </div>
    </SummaryModule>
  );
}

export default DetectionModule;
