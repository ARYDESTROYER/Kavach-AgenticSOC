/**
 * Breakdowns (Round 19 TRIAL, SPEC §5.2): the paired cases by rule, severity, source, entity
 * kind, match tier and the guidance the normal investigation had, then Step use and Lookups by
 * step.
 *
 * Paired and Hidden count every paired case of a row; every answer column counts only the
 * cases that can be shown (classified, or closed with no review pending), so no row reveals an
 * open case's answer. A row's name is a button that opens Cases filtered by that attribute (its
 * accessible name carries the row's figures). Rule names, source labels and step titles are
 * plain text (#9).
 */
import * as React from 'react';

import { Panel, PANEL_GAP } from '@/design-system';
import { ExplainTrigger } from '@/design-system/explain';
import { cn } from '@/lib/cn';
import type { RunbookTrialBreakdownKey, RunbookTrialBreakdownRow, RunbookTrialTelemetry } from '@/lib/types-runbooks';
import { BAR_FILL } from '@/soc/components/BarList';
import { Button } from '@/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import { LOOKUP_TOOL_LABEL } from '../shared/labels';
import { TOOL_LABEL, explainBreakdownRow, explainLookupStep, explainStepUse } from './explain-telemetry';
import type { TrialCaseFilters } from './TrialRecords';
import { TrialFigure } from './parts';
import { ANSWERS_RULE_TEXT, INCUMBENT_LABEL, TIER_LABEL, entityWord, plural, severityWord } from './text';

const PAGE = 25;

const GROUPS: ReadonlyArray<{ key: RunbookTrialBreakdownKey; title: string; filter: keyof TrialCaseFilters }> = [
  { key: 'rule', title: 'Rules', filter: 'rule' },
  { key: 'severity', title: 'Severity', filter: 'severity' },
  { key: 'source', title: 'Source', filter: 'source_id' },
  { key: 'entity_kind', title: 'Entity kind', filter: 'entity_kind' },
  { key: 'tier', title: 'Match tier', filter: 'tier' },
  { key: 'incumbent', title: 'Guidance the normal investigation had', filter: 'incumbent' },
];

/** A row's name: a tier and a guidance kind in words, a missing value as "Not recorded". */
export function rowLabel(group: RunbookTrialBreakdownKey, row: RunbookTrialBreakdownRow): string {
  if (row.key === 'not_recorded') return 'Not recorded';
  if (group === 'tier') return TIER_LABEL[row.key] ?? row.key;
  if (group === 'incumbent') return INCUMBENT_LABEL[row.key as keyof typeof INCUMBENT_LABEL] ?? row.key;
  // A severity and an entity kind are fixed words; every other label stays as it came.
  if (group === 'severity') return severityWord(row.key);
  if (group === 'entity_kind') return entityWord(row.key);
  return row.label || row.key;
}

const COLUMNS: ReadonlyArray<{ key: keyof RunbookTrialBreakdownRow; label: string }> = [
  { key: 'paired', label: 'Paired' },
  { key: 'blinded', label: 'Hidden' },
  { key: 'discordant', label: 'Disagreed' },
  { key: 'trial_right', label: 'Trial right' },
  { key: 'normal_right', label: 'Normal right' },
  { key: 'normal_close', label: 'Normal would close' },
  { key: 'trial_close', label: 'Trial would close' },
];

function BreakdownTable({
  group,
  title,
  rows,
  filter,
  onShowCases,
  note,
}: {
  group: RunbookTrialBreakdownKey;
  title: string;
  rows: RunbookTrialBreakdownRow[];
  filter: keyof TrialCaseFilters;
  onShowCases: (filters: TrialCaseFilters) => void;
  note?: string | null;
}) {
  const [shown, setShown] = React.useState(PAGE);
  const max = Math.max(1, ...rows.map((r) => r.paired));
  const visible = rows.slice(0, shown);
  return (
    <Panel as="section" title={title} caption={ANSWERS_RULE_TEXT} padding="none" data-trial-breakdown={group}>
      {note ? <p className="px-4 pb-2 text-sm text-muted-foreground xl:px-5">{note}</p> : null}
      {!rows.length ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground xl:px-5">No paired case yet.</p>
      ) : (
        <>
          <Table className="min-w-[44rem]" aria-label={`Paired cases by ${title.toLowerCase()}`} scrollLabel={`Paired cases by ${title.toLowerCase()}, scrolls sideways`}>
            <TableHeader>
              <TableRow>
                <TableHead density="compact" className="pl-4 xl:pl-5">
                  {title === 'Rules' ? 'Rule' : title}
                </TableHead>
                {COLUMNS.map((c, i) => (
                  <TableHead key={c.key} density="compact" className={cn('text-right', i === COLUMNS.length - 1 && 'pr-4 xl:pr-5')}>
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => {
                const label = rowLabel(group, row);
                const explanation = explainBreakdownRow(row, label);
                return (
                  <TableRow key={row.key} data-breakdown-row={row.key}>
                    <TableCell density="compact" className="max-w-[20rem] pl-4 xl:pl-5">
                      <button
                        type="button"
                        className="block w-full min-w-0 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => onShowCases({ [filter]: filter === 'tier' ? Number(row.key) : row.key } as TrialCaseFilters)}
                        aria-label={`${explanation.summary} Show these cases.`}
                      >
                        <span className={cn('block truncate text-sm text-primary underline-offset-2 hover:underline', group === 'rule' && 'font-mono text-xs')} title={label}>
                          {label}
                        </span>
                        <span aria-hidden className="mt-1 block h-1 w-full rounded-full bg-muted">
                          <span className={cn('block h-1 rounded-full', BAR_FILL)} style={{ width: `${((row.paired / max) * 100).toFixed(1)}%` }} />
                        </span>
                      </button>
                      {row.shown === 0 && row.paired > 0 ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">{`All ${row.paired.toLocaleString()} hidden while open or in review.`}</span>
                      ) : null}
                    </TableCell>
                    {COLUMNS.map((c, i) => (
                      <TableCell key={c.key} density="compact" className={cn('text-right tabular-nums', i === COLUMNS.length - 1 && 'pr-4 xl:pr-5')}>
                        <ExplainTrigger explanation={explanation} mode="row-hover">
                          <span>{Number(row[c.key]).toLocaleString()}</span>
                        </ExplainTrigger>
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {rows.length > shown ? (
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-muted-foreground xl:px-5">
              <span>{`Showing ${shown.toLocaleString()} of ${rows.length.toLocaleString()}`}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
                Show 25 more
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}

function StepUse({ t, stepTitles }: { t: RunbookTrialTelemetry; stepTitles: ReadonlyMap<string, string> }) {
  return (
    <Panel as="section" title="Step use" caption="Whether the trial used the tool kind each Lookup step names" data-trial-step-use="">
      {!t.step_use.length ? (
        <p className="text-sm text-muted-foreground">This version has no Lookup step.</p>
      ) : (
        <Table aria-label="Lookup steps and the tool the trial used">
          <TableHeader>
            <TableRow>
              <TableHead density="compact">Step</TableHead>
              <TableHead density="compact">Tool it names</TableHead>
              <TableHead density="compact" className="text-right">
                Used
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.step_use.map((row) => (
              <TableRow key={row.step_id}>
                <TableCell density="compact" className="[overflow-wrap:anywhere]">
                  {row.title || stepTitles.get(row.step_id) || row.step_id}
                </TableCell>
                <TableCell density="compact">
                  {row.investigator_tool
                    ? TOOL_LABEL[row.investigator_tool] ?? row.investigator_tool
                    : LOOKUP_TOOL_LABEL[row.lookup_tool as keyof typeof LOOKUP_TOOL_LABEL] ?? row.lookup_tool}
                </TableCell>
                <TableCell density="compact" className="text-right tabular-nums">
                  {row.used && row.investigator_tool ? (
                    <TrialFigure explanation={explainStepUse(row)}>{`Used on ${row.used.count.toLocaleString()} of ${row.used.of.toLocaleString()}`}</TrialFigure>
                  ) : (
                    <span className="text-muted-foreground">No investigator tool does this; people run it.</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}

const LOOKUP_PARTS = [
  { key: 'ok', label: 'Returned data', cls: 'bg-success' },
  { key: 'empty', label: 'Empty', cls: 'bg-muted-foreground/60' },
  { key: 'partial', label: 'Partial', cls: 'bg-warning' },
  { key: 'error', label: 'Failed', cls: 'bg-critical' },
  { key: 'not_applicable', label: 'Did not apply', cls: 'bg-info' },
] as const;

function LookupsByStep({ t, stepTitles }: { t: RunbookTrialTelemetry; stepTitles: ReadonlyMap<string, string> }) {
  const any = t.lookups.some((r) => r.ok + r.empty + r.partial + r.error + r.not_applicable > 0);
  return (
    <Panel as="section" title="Lookups by step" caption="The trial version's lookups run read-only where the normal investigation sent the case to a person" data-trial-lookups="">
      {!t.step_use.length && !t.lookups.length ? (
        <p className="text-sm text-muted-foreground">This version has no Lookup step.</p>
      ) : !any ? (
        <p className="text-sm text-muted-foreground">No lookup dry run yet.</p>
      ) : (
        <div className="space-y-3">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
            {LOOKUP_PARTS.map((p) => (
              <li key={p.key} className="inline-flex items-center gap-1.5">
                <span aria-hidden className={cn('inline-block size-2.5 rounded-sm', p.cls)} />
                {p.label}
              </li>
            ))}
          </ul>
          <ul className="space-y-3">
            {t.lookups.map((row) => {
              const total = row.ok + row.empty + row.partial + row.error + row.not_applicable;
              const title = row.title || stepTitles.get(row.step_id) || (row.step_id === 'other' ? 'Later steps' : row.step_id);
              return (
                <li key={row.step_id} className="space-y-1" data-lookup-step={row.step_id}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">{title}</span>
                    <TrialFigure explanation={explainLookupStep({ ...row, title })}>{plural(total, 'lookup')}</TrialFigure>
                  </div>
                  <span aria-hidden className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
                    {total > 0
                      ? LOOKUP_PARTS.map((p) => {
                          const n = row[p.key];
                          return n ? <span key={p.key} className={cn('block h-2', p.cls)} style={{ width: `${((n / total) * 100).toFixed(1)}%` }} /> : null;
                        })
                      : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Panel>
  );
}

export function TrialBreakdownsView({
  t,
  onShowCases,
  stepTitles = new Map(),
}: {
  t: RunbookTrialTelemetry;
  onShowCases: (filters: TrialCaseFilters) => void;
  stepTitles?: ReadonlyMap<string, string>;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col', PANEL_GAP)} data-trial-breakdowns="">
      {GROUPS.map((g) => (
        <BreakdownTable
          key={g.key}
          group={g.key}
          title={g.title}
          rows={t.breakdowns[g.key] ?? []}
          filter={g.filter}
          onShowCases={onShowCases}
          note={
            g.key === 'rule' && t.rules_truncated
              ? `${plural(t.rules_total, 'rule')}; showing the ${(t.breakdowns.rule ?? []).length.toLocaleString()} with the most paired cases.`
              : null
          }
        />
      ))}
      <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
        <StepUse t={t} stepTitles={stepTitles} />
        <LookupsByStep t={t} stepTitles={stepTitles} />
      </div>
    </div>
  );
}

export default TrialBreakdownsView;
