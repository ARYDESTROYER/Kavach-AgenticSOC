/**
 * The trial's case inspector (Round 19 TRIAL, SPEC §5.2 Cases): one sampled case, its two
 * investigations side by side. A record reader, so a UIF `SideSheet kind="inspector"`:
 * beside the list from 1280px (the list stays live, another row swaps the case), modal below,
 * focus back to the row on close.
 *
 * While a classification can still arrive (the case is open, or closed with its review
 * pending) the record is hidden for every viewer: both columns say so and no arm row
 * renders, so nobody working or reviewing the case learns either answer here. The record's
 * attributes (day, tier, severity, source, entity kind) are not answers and always show.
 * Cost needs `cost:view` (the server sends none otherwise). Rule names, source labels and
 * every other stored value render as text (#9).
 */
import type * as React from 'react';

import { pageHash } from '@/soc/router';
import { useRouteLinkClick } from '@/soc/route-link';
import type { RunbookTrialRecordArmView, RunbookTrialRecordView } from '@/lib/types-runbooks';
import { CaseStatus } from '@/soc/components/badges';
import { SheetDescription, SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';

import { formatDay } from '../shared/dates';
import { explainInspectorWould, TOOL_LABEL } from './explain-telemetry';
import { TrialFigure } from './parts';
import {
  ACTION_SHORT,
  EXCLUSION_LABEL,
  HIDDEN_RECORD_TEXT,
  INCUMBENT_LABEL,
  SHADOW_STATUS_LABEL,
  TIER_LABEL,
  decimal,
  entityWord,
  money,
  percent,
  secondsText,
  severityWord,
  verdictWord,
} from './text';

export interface CaseInspectorProps {
  record: RunbookTrialRecordView | null;
  onOpenChange: (open: boolean) => void;
  costWithheld: boolean;
}

function peopleWords(record: RunbookTrialRecordView): string {
  if (record.people === 'false_positive') return 'False positive';
  if (record.people === 'true_positive') return 'Threat';
  if (record.people == null && record.normal.hidden) return 'Hidden';
  return 'Not classified';
}

function toolsText(tools: Record<string, number> | null | undefined): string {
  if (!tools) return 'Not recorded';
  const parts = Object.entries(tools)
    .filter(([, n]) => n > 0)
    .map(([tool, n]) => `${TOOL_LABEL[tool] ?? tool} ${n.toLocaleString()}`);
  return parts.length ? parts.join(', ') : 'None';
}

interface ArmRow {
  key: string;
  label: string;
  value: (arm: RunbookTrialRecordArmView, armLabel: string) => React.ReactNode;
}

/** The trial column's arm label, as the rows receive it. */
const TRIAL_ARM = 'The trial';

const num = (v: number | null | undefined) => (v == null ? 'Not recorded' : v.toLocaleString());

function armRows(costWithheld: boolean): ArmRow[] {
  return [
    { key: 'verdict', label: 'Verdict', value: (a) => verdictWord(a.verdict) },
    {
      key: 'would',
      label: 'Would',
      value: (a, armLabel) => {
        if (!a.action) return 'No action';
        const words = ACTION_SHORT[a.action];
        return (
          <TrialFigure explanation={explainInspectorWould(armLabel, words, verdictWord(a.verdict), a.confidence, a.risk_score)}>
            {words}
          </TrialFigure>
        );
      },
    },
    {
      key: 'status',
      label: 'Status',
      // The normal investigation's case status, and how the separate investigation ended.
      value: (a, armLabel) =>
        !a.status ? 'Not recorded' : armLabel === TRIAL_ARM ? SHADOW_STATUS_LABEL[a.status] ?? a.status : <CaseStatus status={a.status} size="md" />,
    },
    { key: 'confidence', label: 'Confidence', value: (a) => (a.confidence == null ? 'Not recorded' : percent(a.confidence)) },
    { key: 'risk', label: 'Risk score', value: (a) => (a.risk_score == null ? 'Not recorded' : decimal(a.risk_score)) },
    { key: 'time', label: 'Time', value: (a) => secondsText(a.seconds) },
    { key: 'calls', label: 'Calls', value: (a) => num(a.calls) },
    { key: 'tokens', label: 'Tokens', value: (a) => num(a.tokens) },
    { key: 'tool_steps', label: 'Tool steps', value: (a) => num(a.tool_steps) },
    { key: 'tools', label: 'Tools by kind', value: (a) => toolsText(a.tools) },
    ...(costWithheld ? [] : [{ key: 'cost', label: 'Cost', value: (a: RunbookTrialRecordArmView) => money(a.cost_usd) }]),
  ];
}

function OpenCaseLink({ caseId }: { caseId: string }) {
  const href = pageHash('case_manager', { caseId });
  const onClick = useRouteLinkClick(href);
  return (
    <a
      href={href}
      onClick={onClick}
      className="inline-flex h-9 items-center rounded-md border border-input px-3 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-inspector-open-case=""
    >
      Open case
    </a>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-x-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function CaseInspector({ record, onOpenChange, costWithheld }: CaseInspectorProps) {
  const open = !!record;
  const hidden = !!record && (record.normal.hidden === 'until_closed' || record.with_trial.hidden === 'until_closed');
  const rows = armRows(costWithheld);
  const lookups = record?.lookups ?? null;
  return (
    <SideSheet kind="inspector" open={open} onOpenChange={onOpenChange}>
      <SideSheetContent
        className="overflow-y-auto"
        data-trial-inspector=""
        // Land on the case's title, not on the first figure (whose hover line would open).
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[data-inspector-title]')?.focus();
        }}
      >
        {record ? (
          <div className="space-y-5 p-6">
            <div className="space-y-1 pr-8">
              <SheetTitle tabIndex={-1} className="focus-visible:outline-none" data-inspector-title="">
                {`Case ${record.case_number || record.case_id}`}
              </SheetTitle>
              <SheetDescription>
                {record.rule ? `Rule ${record.rule}. ` : ''}
                Sampled {formatDay(record.sampled_at)}.
              </SheetDescription>
            </div>
            <section aria-label="The two investigations" className="space-y-2">
              {hidden ? (
                <div className="grid grid-cols-2 gap-3" data-inspector-hidden="">
                  {['Normal investigation', 'Trial'].map((label) => (
                    <div key={label} className="rounded-md border border-border/70 px-3 py-2">
                      <p className="text-sm font-medium text-foreground">{label}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{HIDDEN_RECORD_TEXT}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <table className="w-full table-fixed text-sm" data-inspector-arms="">
                  <caption className="sr-only">The normal investigation and the trial, side by side</caption>
                  <thead>
                    <tr className="border-b border-border/70 text-left">
                      <th scope="col" className="w-[8rem] py-1.5 font-normal text-muted-foreground">
                        <span className="sr-only">Figure</span>
                      </th>
                      <th scope="col" className="py-1.5 font-medium text-foreground">
                        Normal investigation
                      </th>
                      <th scope="col" className="py-1.5 font-medium text-foreground">
                        Trial
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.key} className="border-b border-border/50 align-top" data-inspector-row={row.key}>
                        <th scope="row" className="py-1.5 pr-2 text-left font-normal text-muted-foreground">
                          {row.label}
                        </th>
                        <td className="py-1.5 pr-2 text-foreground [overflow-wrap:anywhere]">{row.value(record.normal, 'The normal investigation')}</td>
                        <td className="py-1.5 text-foreground [overflow-wrap:anywhere]">
                          {record.excluded && row.key === 'verdict'
                            ? `Left out: ${record.exclusion_reason ? EXCLUSION_LABEL[record.exclusion_reason] : 'not compared'}`
                            : row.value(record.with_trial, TRIAL_ARM)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section aria-label="The case" className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">The case</h3>
              <dl className="divide-y divide-border/50">
                <Fact label="Day">{record.day ? formatDay(record.day) : formatDay(record.sampled_at)}</Fact>
                <Fact label="Match tier">{record.tier != null ? TIER_LABEL[String(record.tier)] ?? String(record.tier) : 'Not recorded'}</Fact>
                <Fact label="Severity">{severityWord(record.severity)}</Fact>
                <Fact label="Source">{record.source_label || record.source_id || 'Not recorded'}</Fact>
                <Fact label="Entity kind">{entityWord(record.entity_kind)}</Fact>
                <Fact label="Guidance the normal investigation had">{INCUMBENT_LABEL[record.incumbent_kind]}</Fact>
                <Fact label="People">{peopleWords(record)}</Fact>
                <Fact label="Lookups dry run">
                  {hidden
                    ? 'Hidden'
                    : lookups
                      ? `${lookups.ok.toLocaleString()} returned data, ${lookups.empty.toLocaleString()} empty, ${lookups.partial.toLocaleString()} partial, ${lookups.error.toLocaleString()} failed`
                      : 'None'}
                </Fact>
                {record.excluded ? (
                  <Fact label="Left out">{record.exclusion_reason ? EXCLUSION_LABEL[record.exclusion_reason] : 'Yes'}</Fact>
                ) : null}
              </dl>
            </section>
            <OpenCaseLink caseId={record.case_id} />
          </div>
        ) : null}
      </SideSheetContent>
    </SideSheet>
  );
}

export default CaseInspector;
