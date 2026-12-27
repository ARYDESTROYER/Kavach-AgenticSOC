/**
 * Compare methods (Round 21, R21-RBS SPEC 8.3 and 9.4): what each selection method would
 * choose on the recent cases, before their verdict, with the unsaved draft of the Settings
 * block. A task side sheet, its own lazy chunk. It changes nothing and calls no model: AI picks
 * from a shortlist counts its close calls (and, with `cost:view`, what asking would cost).
 *
 * Case titles and rule values are untrusted case data, rendered as text (#9). Loading follows
 * the one loading language (L1 to L12): one ring labelled "Comparing methods" in frames that
 * hold the tables' height, content that lands with the quiet fade, and the server's sentence
 * with Try again on an error.
 */
import * as React from 'react';
import { RefreshCw } from 'lucide-react';

import { cn } from '@/lib/cn';
import { compareRunbookSelection } from '@/lib/api-runbooks';
import type {
  RunbookSelectionComparison,
  RunbookSelectionMethod,
  RunbookSelectionMethodSummary,
} from '@/lib/types-runbooks';
import { LoadingState } from '@/design-system/loading';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { useDemo } from '@/soc/demo';
import { safeRouteHref, useRouteLinkClick } from '@/soc/route-link';
import { pageHash } from '@/soc/router';
import { runbookFailure } from '@/soc/runbooks/shared/errors';
import { Mono } from '@/soc/runbooks/shared/chips';
import { Button } from '@/ui/button';
import { SheetDescription, SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import {
  COMPARE_CHANGES_NOTHING,
  COMPARE_CHOSEN_NOT_SAVED,
  COMPARE_DIFF_CAPTION,
  COMPARE_DIFF_HEADING,
  COMPARE_ERROR,
  COMPARE_FIRST_50,
  COMPARE_IN_USE,
  COMPARE_LOADING,
  COMPARE_NO_CASES,
  COMPARE_NO_DIFFERENCES,
  COMPARE_SUMMARY_CAPTION,
  COMPARE_TITLE,
  METHOD_LABEL,
  SELECTION_METHODS,
  UNAVAILABLE_LABEL,
  asMethod,
  compareCell,
  compareColumns,
  compareModelCalls,
} from './method-words';

export interface CompareMethodsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The unsaved `runbooks.selection` block to compare with. */
  draft: Record<string, unknown>;
  /**
   * The method saved now. When the draft chose another, the saved row reads "(in use)" and the
   * draft's "(chosen, not saved)" (review RBS-X3); absent, the draft's method is the one in use.
   */
  saved?: RunbookSelectionMethod;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: RunbookSelectionComparison }
  | { kind: 'error'; message: string };

function methodName(
  summary: RunbookSelectionMethodSummary,
  inForce: RunbookSelectionMethod,
  saved: RunbookSelectionMethod = inForce,
): string {
  let mark = '';
  if (summary.method === saved) mark = COMPARE_IN_USE;
  else if (summary.method === inForce) mark = COMPARE_CHOSEN_NOT_SAVED;
  return `${METHOD_LABEL[summary.method]}${mark}`;
}

/** The numeric columns of the summary (right aligned, the standard's number rule). */
const NUMERIC_COLUMNS = 4;

function modelCalls(summary: RunbookSelectionMethodSummary): string {
  if (summary.method !== 'ai_shortlist') return 'None';
  return compareModelCalls(summary.close_calls ?? 0, summary.estimated_cost_usd, summary.estimate_simulated);
}

function CaseLink({ id, number }: { id: string; number: string }) {
  const href = safeRouteHref(pageHash('case_manager', { caseId: id }));
  const onClick = useRouteLinkClick(href);
  return (
    <a
      href={href}
      onClick={onClick}
      className="font-mono text-xs text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={`Case ${number || id}`}
    >
      {number || id}
    </a>
  );
}

/** The summary: one row per method (a table from 640px, a stacked list below). */
function SummaryView({ data, saved }: { data: RunbookSelectionComparison; saved?: RunbookSelectionMethod }) {
  const inForce = asMethod(data.in_force);
  const columns = compareColumns(inForce);
  const rows = SELECTION_METHODS.map((m) => data.methods?.find((s) => s.method === m)).filter(
    (s): s is RunbookSelectionMethodSummary => Boolean(s),
  );
  const cells = (s: RunbookSelectionMethodSummary) => [
    s.guides.toLocaleString(),
    s.people_only.toLocaleString(),
    s.fallback_or_none.toLocaleString(),
    s.same_as_in_force.toLocaleString(),
    modelCalls(s),
  ];
  return (
    <section aria-label={COMPARE_SUMMARY_CAPTION} data-compare-summary="">
      <Table containerClassName="hidden sm:block">
        <TableCaption className="mt-0 caption-top pb-2 text-left text-sm font-medium text-foreground">
          {COMPARE_SUMMARY_CAPTION}
        </TableCaption>
        <TableHeader>
          <TableRow>
            {columns.map((c, i) => (
              <TableHead key={c} scope="col" className={cn(i >= 1 && i <= NUMERIC_COLUMNS && 'text-right')}>
                {c}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((s) => (
            <TableRow key={s.method} data-compare-method={s.method}>
              <TableHead scope="row" className="font-medium text-foreground">
                {methodName(s, inForce, saved)}
                {s.available ? null : <span className="block text-xs font-normal text-muted-foreground">{UNAVAILABLE_LABEL}</span>}
              </TableHead>
              {cells(s).map((value, i) => (
                <TableCell key={i} className={cn(i < NUMERIC_COLUMNS ? 'text-right tabular-nums' : 'min-w-[12rem]')}>
                  {value}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="space-y-2 sm:hidden" data-compare-summary-list="">
        <h3 className="text-sm font-medium text-foreground">{COMPARE_SUMMARY_CAPTION}</h3>
        <ul className="divide-y divide-border/70">
          {rows.map((s) => (
            <li key={s.method} className="py-2" data-compare-method={s.method}>
              <p className="text-sm font-medium text-foreground">
                {methodName(s, inForce, saved)}
                {s.available ? null : <span className="block text-xs font-normal text-muted-foreground">{UNAVAILABLE_LABEL}</span>}
              </p>
              <dl className="mt-1 grid grid-cols-[minmax(10rem,1fr)_auto] gap-x-3 gap-y-0.5 text-sm">
                {cells(s).map((value, i) => (
                  <React.Fragment key={i}>
                    <dt className="text-muted-foreground">{columns[i + 1]}</dt>
                    <dd className="text-right tabular-nums text-foreground">{value}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Where they differ: at most 50 cases, one column per method. */
function DifferencesView({ data }: { data: RunbookSelectionComparison }) {
  const diffs = data.differences ?? [];
  return (
    <section aria-labelledby="compare-diff-heading" className="space-y-2" data-compare-differences="">
      <h3 id="compare-diff-heading" className="text-md font-semibold text-foreground">
        {COMPARE_DIFF_HEADING}
      </h3>
      {diffs.length ? (
        <>
          <Table containerClassName="hidden sm:block" scrollLabel={COMPARE_DIFF_CAPTION}>
            <TableCaption className="sr-only">{COMPARE_DIFF_CAPTION}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Case</TableHead>
                <TableHead scope="col">Detection</TableHead>
                {SELECTION_METHODS.map((m) => (
                  <TableHead key={m} scope="col" className="min-w-[9rem]">
                    {METHOD_LABEL[m]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {diffs.map((d) => (
                <TableRow key={d.case_id} data-compare-case={d.case_id}>
                  <TableCell className="align-top">
                    <CaseLink id={d.case_id} number={d.case_number} />
                    <span className="block max-w-[11rem] text-xs text-muted-foreground [overflow-wrap:break-word]">{d.title}</span>
                  </TableCell>
                  <TableCell className="align-top">
                    {d.rule ? (
                      <Mono title={d.rule} className="inline-block max-w-[12rem] truncate align-top [overflow-wrap:normal]">
                        {d.rule}
                      </Mono>
                    ) : null}
                  </TableCell>
                  {SELECTION_METHODS.map((m) => {
                    const pick = d.picks?.[m];
                    return (
                      <TableCell key={m} className="min-w-[9rem] align-top text-sm [overflow-wrap:break-word]">
                        {pick ? compareCell(pick) : ''}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ul className="divide-y divide-border/70 sm:hidden" data-compare-differences-list="">
            {diffs.map((d) => (
              <li key={d.case_id} className="space-y-1 py-2">
                <p>
                  <CaseLink id={d.case_id} number={d.case_number} />
                  <span className="block text-sm text-foreground [overflow-wrap:anywhere]">{d.title}</span>
                </p>
                {d.rule ? <Mono>{d.rule}</Mono> : null}
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
                  {SELECTION_METHODS.map((m) => {
                    const pick = d.picks?.[m];
                    return (
                      <React.Fragment key={m}>
                        <dt className="text-muted-foreground">{METHOD_LABEL[m]}</dt>
                        <dd className="text-foreground [overflow-wrap:anywhere]">{pick ? compareCell(pick) : ''}</dd>
                      </React.Fragment>
                    );
                  })}
                </dl>
              </li>
            ))}
          </ul>
          {data.truncated ? <p className="text-xs text-muted-foreground">{COMPARE_FIRST_50}</p> : null}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{data.considered ? COMPARE_NO_DIFFERENCES : COMPARE_NO_CASES}</p>
      )}
    </section>
  );
}

export function CompareMethodsBody({
  draft,
  active,
  saved,
}: {
  draft: Record<string, unknown>;
  active: boolean;
  saved?: RunbookSelectionMethod;
}) {
  const { active: demo } = useDemo();
  const [state, setState] = React.useState<LoadState>({ kind: 'loading' });
  const [tick, setTick] = React.useState(0);
  const draftKey = JSON.stringify(draft);
  React.useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    setState({ kind: 'loading' });
    compareRunbookSelection({ settings: { runbooks: { selection: JSON.parse(draftKey) as Record<string, unknown> } } }, controller.signal)
      .then((data) => setState({ kind: 'ready', data }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ kind: 'error', message: runbookFailure(err, COMPARE_ERROR).message });
      });
    return () => controller.abort();
  }, [active, draftKey, tick]);

  if (state.kind === 'loading') {
    // One ring, in a frame that holds the summary and the first rows of the differences.
    return <LoadingState label={COMPARE_LOADING} layout="table" shape="rows" shapeRows={6} className="min-h-[24rem]" />;
  }
  if (state.kind === 'error') {
    return (
      <div className="space-y-2" data-compare-error="">
        <p role="alert" className="text-sm text-critical-text">
          {state.message}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setTick((t) => t + 1)}>
          <RefreshCw aria-hidden />
          Try again
        </Button>
      </div>
    );
  }
  const { data } = state;
  return (
    <div className="loading-land space-y-6" data-compare-ready="">
      <p className="text-sm text-muted-foreground">
        {`${data.window_label}, ${data.considered.toLocaleString()} ${data.considered === 1 ? 'case' : 'cases'}, as they stood before their verdict.`}
      </p>
      {data.note ? (
        demo ? (
          <div data-compare-note="">
            <DemoNotice>{demoNoteText(data.note)}</DemoNotice>
          </div>
        ) : (
          <p className="text-sm text-foreground" data-compare-note="">
            {data.note}
          </p>
        )
      ) : null}
      <SummaryView data={data} saved={saved} />
      <DifferencesView data={data} />
    </div>
  );
}

/** The Demo notice says "Demo mode:" itself, so the server's note loses its own prefix. */
export function demoNoteText(note: string): string {
  return note.replace(/^Demo mode:\s*/i, '');
}

export function CompareMethodsSheet({ open, onOpenChange, draft, saved }: CompareMethodsSheetProps) {
  const titleRef = React.useRef<HTMLHeadingElement | null>(null);
  return (
    <SideSheet kind="task" open={open} onOpenChange={onOpenChange}>
      <SideSheetContent
        width="xl"
        className="gap-0 overflow-y-auto p-0"
        data-testid="compare-methods-sheet"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
      >
        <div className="space-y-5 p-5 sm:p-6">
          <div className="min-w-0 space-y-1 pr-10">
            <SheetTitle
              ref={titleRef}
              tabIndex={-1}
              className="text-lg outline-none"
            >
              {COMPARE_TITLE}
            </SheetTitle>
            <SheetDescription>{COMPARE_CHANGES_NOTHING}</SheetDescription>
          </div>
          <CompareMethodsBody draft={draft} active={open} saved={saved} />
        </div>
      </SideSheetContent>
    </SideSheet>
  );
}

export default CompareMethodsSheet;
