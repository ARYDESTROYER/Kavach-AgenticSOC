/**
 * "Why this runbook" (Round 14, SPEC §4.10.4, §4.10.11; Round 21, R21-RBS SPEC 8.4): the
 * stored reason a runbook is on the case, in a 24rem popover from the runbook strip. The
 * matched criteria, every criterion that was checked, the pinned version, and the selection
 * rules behind "How matching works".
 *
 * Round 21: a run attached with a selection record (`attached_reason.selection`) adds the
 * method line, one summary sentence, the posture worded as an attachment and whether the
 * runbook guided the investigation; an older run reads as before. The popover stays a short
 * summary with nothing that loads and no nested floating layer: Details closes it and opens
 * the lazy details sheet, and "Start another runbook" closes it and opens Start runbook; focus
 * returns to this button when either closes.
 *
 * The explanation was written when the run attached; it is shown as it was stored (rule names
 * and tags are case data, rendered as text nodes, #9). A runbook that guides the agent can
 * change what it concludes; a runbook never closes or escalates a case (#3, RBS-D24).
 */
import * as React from 'react';
import { Check, ChevronDown, Info, Minus } from 'lucide-react';

import { cn } from '@/lib/cn';
import { Button } from '@/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import type { MatchExplanation, MatchedCriterion, MatchValue, RunbookRun } from '@/lib/types-runbooks';
import {
  CASE_STATUS_WORD,
  CRITERION_LABEL,
  ENTITY_TYPE_LABEL,
  SEVERITY_WORD,
  VERDICT_WORD,
  describeExplanation,
  missedSentence,
  TIER_LABEL,
  Mono,
} from '@/soc/runbooks/shared';
import type { RunbookEntityType, RunbookVerdict, SeverityLevel } from '@/lib/types-runbooks';

import { selectionOfReason } from '@/soc/runbooks/selection/case-line';
import {
  DETAILS_BUTTON,
  GUIDANCE_SENTENCE,
  HOW_IT_WORKS,
  RULES_HOW_IT_WORKS,
  START_ANOTHER,
  WHY_TITLE,
  asMethod,
  howItWorksHeading,
} from '@/soc/runbooks/selection/method-words';
import { WhySelection } from '@/soc/runbooks/selection/WhySelection';

import { actorName, attachNote, attachedLine, isMatchExplanation, utcTime, type NameOf } from './model';

// The details sheet is its own chunk, fetched when Details is first pressed.
const SelectionDetailsSheet = React.lazy(() => import('@/soc/runbooks/selection/SelectionDetailsSheet'));

const CODE_CRITERIA = new Set(['rule_ids', 'mitre', 'any_tags', 'sources']);

function values(value: MatchValue): string[] {
  if (value === null || value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).map((v) => String(v));
}

/** One matched criterion's value, as identifiers or words. */
function MatchedValue({ item }: { item: MatchedCriterion }) {
  const list = values(item.value);
  if (CODE_CRITERIA.has(item.criterion)) {
    return (
      <span className="flex flex-wrap gap-1">
        {list.map((v, i) => (
          <Mono key={`${v}-${i}`}>{item.criterion === 'sources' && v.startsWith('type:') ? `type ${v.slice(5)}` : v}</Mono>
        ))}
      </span>
    );
  }
  let text: string;
  switch (item.criterion) {
    case 'entity_types':
      text = list.map((v) => ENTITY_TYPE_LABEL[v as RunbookEntityType] ?? v).join(', ');
      break;
    case 'severity_at_least':
      text = `${SEVERITY_WORD[list[0] as SeverityLevel] ?? list[0] ?? ''} or higher`;
      break;
    case 'verdicts':
      text = list.map((v) => VERDICT_WORD[v as RunbookVerdict] ?? v).join(', ');
      break;
    case 'statuses':
      text = list.map((v) => CASE_STATUS_WORD[v] ?? v).join(', ');
      break;
    case 'min_event_count': {
      const count = Number(list[0] ?? 0) || 0;
      text = `At least ${count.toLocaleString()} events`;
      break;
    }
    case 'always':
      text = 'Any case that needs a person';
      break;
    default:
      text = list.join(', ');
  }
  return <span className="text-foreground">{text}</span>;
}

export interface WhyAttachedContentProps {
  run: RunbookRun;
  /** The newer published version, when one exists. */
  newerVersion?: number | null;
  nameOf?: NameOf;
  /** The current title of another runbook on the case (for the guidance line). */
  titleOf?: (id: string) => string | null;
  now?: Date;
}

/** The matched and missed criteria of a Rules explanation (the popover and the details sheet). */
export function CriteriaList({ explanation }: { explanation: MatchExplanation | null }) {
  if (!explanation || !(explanation.matched.length || explanation.missed.length)) return null;
  return (
    <ul className="space-y-1.5" aria-label="Criteria">
      {explanation.matched.map((item, i) => (
        <li key={`m-${item.criterion}-${i}`} className="grid grid-cols-[1rem_6rem_minmax(0,1fr)] items-start gap-x-2 text-sm">
          <Check className="mt-0.5 size-4 text-success-text" aria-hidden />
          <span className="text-muted-foreground">
            {CRITERION_LABEL[item.criterion]}
            <span className="sr-only">, matched</span>
          </span>
          <span className="min-w-0">
            <MatchedValue item={item} />
          </span>
        </li>
      ))}
      {explanation.missed.map((item, i) => (
        <li key={`x-${item.criterion}-${i}`} className="grid grid-cols-[1rem_6rem_minmax(0,1fr)] items-start gap-x-2 text-sm">
          <Minus className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">
            {CRITERION_LABEL[item.criterion]}
            <span className="sr-only">, not matched</span>
          </span>
          <span className="min-w-0 text-xs text-muted-foreground">{missedSentence(item)}</span>
        </li>
      ))}
    </ul>
  );
}

export interface WhyAttachedActions {
  /** Close the popover and open the details sheet. */
  onDetails?: () => void;
  /** Close the popover and open Start runbook (holders of `runbooks:run`). */
  onStartAnother?: () => void;
}

export function WhyAttachedContent({
  run,
  newerVersion = null,
  nameOf,
  titleOf,
  now = new Date(),
  onDetails,
  onStartAnother,
}: WhyAttachedContentProps & WhyAttachedActions) {
  const [how, setHow] = React.useState(false);
  const howId = React.useId();
  const reason = run.attached_reason;
  const explanation = isMatchExplanation(reason) ? reason : null;
  const record = run.attached_by === 'rule' ? selectionOfReason(reason) : null;
  const rulesView = !record || record.method === 'rules';
  // The disclosure explains the method that chose this run (review RBS-X5); Rules and older
  // runs keep the three paragraphs the popover has said since Round 14.
  const method = record ? asMethod(record.method) : 'rules';
  const note = attachNote(run);
  const who = actorName(run.attached_actor, nameOf);
  let summary: string;
  if (run.attached_by === 'person') summary = `Added by ${who}.`;
  else if (run.attached_by === 'suggestion') summary = `Suggested by the AI, accepted by ${who}.`;
  else summary = describeExplanation(explanation);

  return (
    <div className="space-y-3" data-why-attached="">
      <div>
        <p className="text-sm font-semibold text-foreground">{WHY_TITLE}</p>
        {record ? (
          <div className="mt-1">
            <WhySelection record={record} title={run.title} titleOf={titleOf} />
          </div>
        ) : null}
        {rulesView ? (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {summary}
            {explanation && run.attached_by !== 'person' && run.attached_by !== 'suggestion' ? (
              <span className="block">{TIER_LABEL[explanation.tier]}</span>
            ) : null}
          </p>
        ) : null}
        {note ? (
          <p className="mt-1.5 rounded-md bg-muted/60 px-2 py-1 text-xs text-foreground">
            <span className="text-muted-foreground">Note: </span>
            {note}
          </p>
        ) : null}
      </div>

      {rulesView ? <CriteriaList explanation={explanation} /> : null}

      <div className="space-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
        <p>
          {attachedLine(run, nameOf, now)}. This case keeps version {run.version.toLocaleString()} even if a newer
          version is published.
          {newerVersion ? ` Version ${newerVersion.toLocaleString()} is published; Switch version in the menu moves this run to it.` : ''}
        </p>
        {run.completed_at ? <p>Completed at {utcTime(run.completed_at, now)}.</p> : null}
        <p className="font-medium text-foreground">{GUIDANCE_SENTENCE}</p>
      </div>

      {onDetails || onStartAnother ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {onDetails ? (
            <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onDetails} data-why-details="">
              {DETAILS_BUTTON}
            </Button>
          ) : null}
          {onStartAnother ? (
            <button
              type="button"
              onClick={onStartAnother}
              className="inline-flex min-h-6 items-center rounded-sm text-xs font-medium text-secondary-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-why-start-another=""
            >
              {START_ANOTHER}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="border-t border-border pt-2">
        <button
          type="button"
          aria-expanded={how}
          aria-controls={howId}
          onClick={() => setHow((v) => !v)}
          className="inline-flex min-h-6 items-center gap-1 rounded-sm text-xs font-medium text-secondary-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown className={cn('size-3.5 transition-transform duration-fast', how && 'rotate-180')} aria-hidden />
          {method === 'rules' ? 'How matching works' : howItWorksHeading(method)}
        </button>
        <div id={howId} hidden={!how} className="mt-2 space-y-1.5 text-xs text-muted-foreground" data-why-how={method}>
          {method === 'rules' ? (
            <>
              {RULES_HOW_IT_WORKS.map((p) => (
                <p key={p}>{p}</p>
              ))}
              {explanation?.tie ? <p>More than one runbook matched equally here; the first by name was chosen.</p> : null}
            </>
          ) : (
            <p>{HOW_IT_WORKS[method]}</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** The strip's "Why this runbook" control: a text button, or an icon button on a narrow pane. */
export function WhyAttachedButton({
  iconOnly = false,
  onStartAnother,
  ...props
}: WhyAttachedContentProps & {
  iconOnly?: boolean;
  /** Open Start runbook; focus returns to the element it is given when the dialog closes. */
  onStartAnother?: (returnFocusTo: HTMLElement | null) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [details, setDetails] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const explanation = isMatchExplanation(props.run.attached_reason) ? props.run.attached_reason : null;
  const record = props.run.attached_by === 'rule' ? selectionOfReason(props.run.attached_reason) : null;
  // Close the popover first, then open the next surface once focus is back on this button,
  // so the surface that opens remembers it and hands focus back to it on close.
  // The popover's exit animation keeps its Details button on the page for a frame, so the
  // button gets focus back first and the sheet is told where focus returns (review RBS-X1).
  const after = (next: () => void) => () => {
    setOpen(false);
    window.requestAnimationFrame(() => {
      triggerRef.current?.focus();
      next();
    });
  };
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          {iconOnly ? (
            <Button
              ref={triggerRef}
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 text-muted-foreground"
              aria-label={WHY_TITLE}
            >
              <Info aria-hidden />
            </Button>
          ) : (
            <Button ref={triggerRef} variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
              <Info aria-hidden />
              {WHY_TITLE}
            </Button>
          )}
        </PopoverTrigger>
        <PopoverContent
          aria-label={WHY_TITLE}
          align={iconOnly ? 'end' : 'start'}
          sideOffset={6}
          // The phone layout's 16px side gutter holds for the popover too.
          collisionPadding={16}
          className="w-[min(24rem,calc(100vw-2rem))]"
        >
          <WhyAttachedContent
            {...props}
            onDetails={after(() => setDetails(true))}
            onStartAnother={onStartAnother ? after(() => onStartAnother(triggerRef.current)) : undefined}
          />
        </PopoverContent>
      </Popover>
      {details ? (
        <React.Suspense fallback={null}>
          <SelectionDetailsSheet
            open={details}
            onOpenChange={setDetails}
            run={props.run}
            record={record}
            explanation={explanation}
            criteria={<CriteriaList explanation={explanation} />}
            titleOf={props.titleOf}
            returnFocusRef={triggerRef}
          />
        </React.Suspense>
      ) : null}
    </>
  );
}
