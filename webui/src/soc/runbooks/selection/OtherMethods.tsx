/**
 * "Other methods on this case" in the Why this runbook details sheet (Round 21, R21-RBS SPEC
 * 8.4, RBS-D16): what each method would choose on the case now, at no cost. It reads
 * `GET /api/cases/{case_id}/runbooks/selection` when the sheet opens and holds its height while
 * it loads. AI picks' close call says the AI would be asked and points to Suggest a runbook; it
 * never asks the model. A Weighted score or Similar description row expands in place to its
 * factor bars or shared words.
 *
 * Titles are Published runbook text and rule names are case data, rendered as text (#9).
 */
import * as React from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';

import { cn } from '@/lib/cn';
import { getCaseRunbookSelection } from '@/lib/api-runbooks';
import type { RunbookCaseSelection, RunbookMethodPick } from '@/lib/types-runbooks';
import { LoadingState } from '@/design-system/loading';
import { runbookFailure } from '@/soc/runbooks/shared/errors';
import { Mono } from '@/soc/runbooks/shared/chips';
import { Button } from '@/ui/button';

import { FactorBars } from './FactorBars';
import { closenessRows, factorRows } from './factor-text';
import {
  COMPARE_IN_USE,
  METHOD_LABEL,
  OTHER_METHODS_CAPTION,
  OTHER_METHODS_COLUMNS,
  OTHER_METHODS_ERROR,
  OTHER_METHODS_HEADING,
  OTHER_METHODS_LOADING,
  SELECTION_METHODS,
  SHARED_WORDS_HEADING,
  UNAVAILABLE_LABEL,
  asMethod,
  compareCell,
  otherMethodWhy,
} from './method-words';

type State = { kind: 'loading' } | { kind: 'ready'; data: RunbookCaseSelection } | { kind: 'error'; message: string };

export interface OtherMethodsProps {
  caseId: string;
  /** Load now (the sheet is open). */
  active: boolean;
  /** The Rules explanation of the run's own runbook, when the run is that runbook. */
  rulesExplanation?: { runbookId: string; sentence: string } | null;
  /** A test passes its own reader. */
  read?: (caseId: string, signal?: AbortSignal) => Promise<RunbookCaseSelection>;
}

function Expanded({ pick, id }: { pick: RunbookMethodPick; id: string }) {
  const method = asMethod(pick.method);
  if (method === 'scored') {
    const rows = factorRows(pick.record);
    return rows.length ? (
      <div id={id} className="pt-2">
        <FactorBars rows={rows} label={`${METHOD_LABEL.scored} factors`} />
      </div>
    ) : (
      <p id={id} className="pt-2 text-sm text-muted-foreground">
        No factor was recorded.
      </p>
    );
  }
  const terms = pick.record.shared_terms ?? [];
  const rows = closenessRows(pick.record, pick.title || 'The best runbook');
  return (
    <div id={id} className="space-y-2 pt-2">
      {terms.length ? (
        <div>
          <p className="text-xs font-medium text-muted-foreground">{SHARED_WORDS_HEADING}</p>
          <p className="mt-1 flex flex-wrap gap-1">
            {terms.map((term) => (
              <Mono key={term}>{term}</Mono>
            ))}
          </p>
        </div>
      ) : null}
      <FactorBars rows={rows} label={`${METHOD_LABEL.similar} closeness`} />
    </div>
  );
}

function PickRow({
  pick,
  inForce,
  rulesExplanation,
}: {
  pick: RunbookMethodPick;
  inForce: string;
  rulesExplanation?: OtherMethodsProps['rulesExplanation'];
}) {
  const [open, setOpen] = React.useState(false);
  const panelId = React.useId();
  const method = asMethod(pick.method);
  const expandable = method === 'scored' || method === 'similar';
  const choose = compareCell({ title: pick.title, posture: pick.posture, needs_ai: pick.needs_ai });
  const why = otherMethodWhy(method, pick.record, {
    title: pick.title,
    needsAi: pick.needs_ai,
    explanation: rulesExplanation && rulesExplanation.runbookId === pick.runbook_id ? rulesExplanation.sentence : null,
  });
  return (
    <li className="py-2" data-other-method={method}>
      <div className="grid gap-x-3 gap-y-1 sm:grid-cols-[10rem_minmax(0,12rem)_minmax(0,1fr)]">
        <p className="text-sm font-medium text-foreground">
          <span className="sr-only">{OTHER_METHODS_COLUMNS[0]}: </span>
          {METHOD_LABEL[method]}
          {method === inForce ? COMPARE_IN_USE : ''}
          {pick.available ? null : <span className="block text-xs font-normal text-muted-foreground">{UNAVAILABLE_LABEL}</span>}
        </p>
        <p className="text-sm text-foreground [overflow-wrap:anywhere]">
          <span className="sr-only">{OTHER_METHODS_COLUMNS[1]}: </span>
          {choose}
        </p>
        <div className="min-w-0 text-sm text-muted-foreground">
          <span className="sr-only">{OTHER_METHODS_COLUMNS[2]}: </span>
          <span className="tabular-nums">{why}</span>
          {expandable ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpen((v) => !v)}
              className="ml-1 inline-flex min-h-6 items-center gap-0.5 rounded-sm text-xs font-medium text-secondary-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronDown className={cn('size-3.5 transition-transform duration-fast', open && 'rotate-180')} aria-hidden />
              {open ? 'Hide' : 'Show'} {method === 'scored' ? 'factors' : 'words'}
            </button>
          ) : null}
        </div>
      </div>
      {expandable && open ? <Expanded pick={pick} id={panelId} /> : null}
    </li>
  );
}

export function OtherMethods({ caseId, active, rulesExplanation = null, read = getCaseRunbookSelection }: OtherMethodsProps) {
  const [state, setState] = React.useState<State>({ kind: 'loading' });
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    setState({ kind: 'loading' });
    read(caseId, controller.signal)
      .then((data) => setState({ kind: 'ready', data }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ kind: 'error', message: runbookFailure(err, OTHER_METHODS_ERROR).message });
      });
    return () => controller.abort();
  }, [active, caseId, read, tick]);

  return (
    <section aria-labelledby="other-methods-heading" className="space-y-2" data-other-methods="">
      <h3 id="other-methods-heading" className="text-md font-semibold text-foreground">
        {OTHER_METHODS_HEADING}
      </h3>
      <p className="sr-only" aria-live="polite">
        {state.kind === 'ready' ? `${OTHER_METHODS_CAPTION} is shown.` : ''}
      </p>
      {state.kind === 'loading' ? (
        // Holds the height of the caption, the column names and the four rows it replaces, as
        // measured on the ready list (review RBS-X19).
        <LoadingState label={OTHER_METHODS_LOADING} layout="panel" shape="rows" shapeRows={4} className="min-h-[15.5rem]" />
      ) : state.kind === 'error' ? (
        <div className="min-h-[15.5rem] space-y-2">
          <p role="alert" className="text-sm text-critical-text">
            {state.message}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setTick((t) => t + 1)}>
            <RefreshCw aria-hidden />
            Try again
          </Button>
        </div>
      ) : (
        <div className="loading-land min-h-[15.5rem] space-y-2">
          <p className="text-xs text-muted-foreground">{OTHER_METHODS_CAPTION}</p>
          {/* The column names, for sighted readers from 640px; each cell names its own for a
              screen reader, so the stacked phone list reads the same. */}
          <div aria-hidden className="hidden gap-x-3 border-b border-border pb-1 text-xs font-medium text-muted-foreground sm:grid sm:grid-cols-[10rem_minmax(0,12rem)_minmax(0,1fr)]">
            {OTHER_METHODS_COLUMNS.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          <ul aria-label={OTHER_METHODS_CAPTION} className="divide-y divide-border/70" data-other-methods-list="">
            {SELECTION_METHODS.map((m) => state.data.picks?.find((p) => p.method === m))
              .filter((p): p is RunbookMethodPick => Boolean(p))
              .map((pick) => (
                <PickRow key={pick.method} pick={pick} inForce={state.data.in_force} rulesExplanation={rulesExplanation} />
              ))}
          </ul>
          {state.data.note ? (
            <p className="text-sm text-foreground" data-other-methods-note="">
              {state.data.note}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

export default OtherMethods;
