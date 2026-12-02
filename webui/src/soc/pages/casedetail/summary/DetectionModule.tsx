/**
 * The Summary's "Detection" module (Round 17): what the source said, in short. The trigger
 * sentence the detection recorded (clamped to three lines; the whole sentence is in its
 * title and on Evidence), then two rows: the primary Entity (its type, value and scope,
 * with Copy and Ask AI) and the Events (a raw count and two recorded times).
 *
 * The rule and the source are not repeated here (orchestrator D1): the rule is in the case
 * title, and both are the inspector's Source and entity section and on Evidence.
 *
 * SECURITY (#9): the trigger sentence and the entity are UNTRUSTED source data, rendered as
 * a text node and inside an InlineCode fence. Read only (#3).
 */
import type { Case } from '@/lib/types';

import { InlineCode } from '@/soc/components/CodeBlock';

import { AskAi } from '../AskAi';
import { triggerSentence } from '../EvidencePanel';
import { CopyChip } from '../shared';
import { detectionFacts } from './model';
import { SummaryLink, SummaryModule } from './SummaryModule';

/** Whether the Detection module has something to show. */
export function hasDetection(c: Case): boolean {
  const facts = detectionFacts(c);
  return Boolean(triggerSentence(c) || facts.entity || facts.events);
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
  const sentence = triggerSentence(c);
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
      {sentence ? (
        <p
          className="line-clamp-3 text-base text-foreground [overflow-wrap:anywhere]"
          title={sentence}
          data-testid="summary-trigger"
          data-summary-value="quoted"
        >
          {/* UNTRUSTED: plain text. */}
          {sentence}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="summary-trigger">
          The detection recorded no reason sentence.
        </p>
      )}

      {entity || eventsText ? (
        <dl
          className="mt-4 grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2.5 text-sm"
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
                    className="min-h-6 rounded-sm text-muted-foreground underline decoration-transparent underline-offset-4 transition-colors hover:text-foreground hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Entity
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
    </SummaryModule>
  );
}

export default DetectionModule;
