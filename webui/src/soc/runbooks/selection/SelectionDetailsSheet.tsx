/**
 * Why this runbook, in detail (Round 21, R21-RBS SPEC 8.4 and 9.3): a task side sheet, its own
 * lazy chunk, opened from the popover's Details. Per method: Weighted score's factor bars with
 * an Explain trigger on the score, Similar description's shared words and closeness bars, AI
 * picks' shortlist, choice and reason (marked AI text in words), or Rules' criteria; then "How
 * {method} works" and Other methods on this case. Focus moves to the title on open; the sheet
 * hands focus back to the strip's Why button when it closes.
 *
 * Recorded case data and AI text render as text (#9). Nothing here changes the case (#3).
 */
import * as React from 'react';

import { ExplainTrigger } from '@/design-system/explain';
import { explainSelectionScore, weightText } from '@/lib/explain/selection';
import type { MatchExplanation, RunbookRun, RunbookSelectionRecord } from '@/lib/types-runbooks';
import { describeExplanation } from '@/soc/runbooks/shared/explain';
import { Mono, ProvenanceChip } from '@/soc/runbooks/shared/chips';
import { SheetDescription, SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';

import { FactorBars } from './FactorBars';
import { closenessRows, factorRows, factorText, recordTechniques } from './factor-text';
import {
  AI_REASON_LABEL,
  AI_SHORTLIST_HEADING,
  GUIDANCE_SENTENCE,
  HOW_IT_WORKS,
  METHOD_LABEL,
  RULES_HOW_IT_WORKS,
  SHARED_WORDS_HEADING,
  WHY_TITLE,
  asMethod,
  howItWorksHeading,
  scoreText,
  scoredSummary,
  similarSourceLine,
  similarSummary,
} from './method-words';
import { OtherMethods } from './OtherMethods';
import { WhySelection, selectionSentence } from './WhySelection';

export interface SelectionDetailsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  run: RunbookRun;
  record: RunbookSelectionRecord | null;
  explanation: MatchExplanation | null;
  /** The Rules criteria list of the popover, reused here. */
  criteria?: React.ReactNode;
  titleOf?: (id: string) => string | null;
  /** The strip's Why button: focus returns to it when the sheet closes (review RBS-X1). */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

function ScoredDetail({ record }: { record: RunbookSelectionRecord }) {
  const explanation = explainSelectionScore(record, { labelOf: factorText });
  const rows = factorRows(record);
  return (
    <div className="space-y-3" data-details-scored="">
      <p className="text-sm text-foreground">
        {typeof record.score === 'number' ? (
          <>
            {'Score '}
            <ExplainTrigger explanation={explanation}>
              <span className="font-mono tabular-nums">{weightText(record.score)}</span>
            </ExplainTrigger>
            {` against a bar of ${scoreText(record.bar)}.`}
          </>
        ) : (
          scoredSummary(record.score, record.bar)
        )}
      </p>
      <FactorBars rows={rows} label={`${METHOD_LABEL.scored} factors`} />
    </div>
  );
}

function SimilarDetail({ record, title }: { record: RunbookSelectionRecord; title: string }) {
  const terms = record.shared_terms ?? [];
  const source = similarSourceLine(record.rule_names_used ?? [], recordTechniques(record));
  return (
    <div className="space-y-3" data-details-similar="">
      {terms.length ? (
        <div>
          <h4 className="text-sm font-medium text-foreground">{SHARED_WORDS_HEADING}</h4>
          <p className="mt-1 flex flex-wrap gap-1">
            {terms.map((term) => (
              <Mono key={term}>{term}</Mono>
            ))}
          </p>
        </div>
      ) : null}
      {source ? <p className="text-sm text-muted-foreground">{source}</p> : null}
      <FactorBars rows={closenessRows(record, title)} label={`${METHOD_LABEL.similar} closeness`} />
      {typeof record.score === 'number' ? (
        <p className="text-sm tabular-nums text-foreground">{similarSummary(record.score, record.runner_up_score)}</p>
      ) : null}
    </div>
  );
}

function AiDetail({
  record,
  title,
  runbookId,
  titleOf,
}: {
  record: RunbookSelectionRecord;
  title: string;
  runbookId: string;
  titleOf?: (id: string) => string | null;
}) {
  const ai = record.ai;
  const sentence = selectionSentence(record, title);
  // A shortlisted runbook by its title where the case knows it; its id otherwise (review RBS-X19).
  const nameOf = (id: string) => (id === runbookId ? title : (titleOf?.(id) ?? null));
  return (
    <div className="space-y-3" data-details-ai="">
      {ai?.shortlist?.length ? (
        <div>
          <h4 className="text-sm font-medium text-foreground">{AI_SHORTLIST_HEADING}</h4>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-sm text-foreground">
            {ai.shortlist.map((id) => {
              const name = nameOf(id);
              return <li key={id}>{name ? <span className="[overflow-wrap:anywhere]">{name}</span> : <Mono>{id}</Mono>}</li>;
            })}
          </ol>
        </div>
      ) : null}
      {sentence ? <p className="text-sm text-foreground">{sentence}</p> : null}
      {ai?.reason ? (
        <div className="space-y-1" data-details-ai-reason="">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            {AI_REASON_LABEL}
            <ProvenanceChip kind="ai">AI</ProvenanceChip>
          </p>
          <p className="rounded-md bg-muted/60 px-3 py-2 text-sm text-foreground [overflow-wrap:anywhere]">{ai.reason}</p>
        </div>
      ) : null}
    </div>
  );
}

export function SelectionDetailsSheet({
  open,
  onOpenChange,
  run,
  record,
  explanation,
  criteria,
  titleOf,
  returnFocusRef,
}: SelectionDetailsSheetProps) {
  const titleRef = React.useRef<HTMLHeadingElement | null>(null);
  const method = record ? asMethod(record.method) : 'rules';
  const decided = record?.decided_by ? asMethod(record.decided_by) : method;
  return (
    <SideSheet kind="task" open={open} onOpenChange={onOpenChange}>
      <SideSheetContent
        width="lg"
        className="gap-0 overflow-y-auto p-0"
        data-testid="selection-details-sheet"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          const opener = returnFocusRef?.current;
          if (opener && opener.isConnected) {
            event.preventDefault();
            opener.focus();
          }
        }}
      >
        <div className="space-y-6 p-5 sm:p-6">
          <div className="min-w-0 space-y-1 pr-10">
            <SheetTitle
              ref={titleRef}
              tabIndex={-1}
              className="text-lg outline-none"
            >
              {WHY_TITLE}
            </SheetTitle>
            <SheetDescription className="[overflow-wrap:anywhere]">{`${run.title} · version ${run.version.toLocaleString()}`}</SheetDescription>
          </div>

          <section className="space-y-3" aria-label="This runbook">
            {record ? <WhySelection record={record} title={run.title} titleOf={titleOf} withSentence={false} /> : null}
            {method === 'scored' || (method === 'ai_shortlist' && decided === 'scored' && record?.factors?.length) ? (
              record ? <ScoredDetail record={record} /> : null
            ) : method === 'similar' && record ? (
              <SimilarDetail record={record} title={run.title} />
            ) : method === 'ai_shortlist' && record ? (
              <AiDetail record={record} title={run.title} runbookId={run.runbook_id} titleOf={titleOf} />
            ) : (
              <div className="space-y-2" data-details-rules="">
                <p className="text-sm text-foreground">{describeExplanation(explanation)}</p>
                {criteria}
              </div>
            )}
          </section>

          <section aria-labelledby="how-it-works-heading" className="space-y-1.5">
            <h3 id="how-it-works-heading" className="text-md font-semibold text-foreground">
              {howItWorksHeading(method)}
            </h3>
            {method === 'rules' ? (
              RULES_HOW_IT_WORKS.map((p) => (
                <p key={p} className="text-sm text-muted-foreground">
                  {p}
                </p>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">{HOW_IT_WORKS[method]}</p>
            )}
            <p className="text-sm font-medium text-foreground">{GUIDANCE_SENTENCE}</p>
          </section>

          <OtherMethods
            caseId={run.case_id}
            active={open}
            rulesExplanation={explanation ? { runbookId: run.runbook_id, sentence: describeExplanation(explanation) } : null}
          />
        </div>
      </SideSheetContent>
    </SideSheet>
  );
}

export default SelectionDetailsSheet;
