/**
 * The breakdowns of a trial (Round 17): by the guidance the normal investigation had (no
 * runbook, an earlier version of this runbook, or another runbook: the "compared with what"
 * the operator asked about) and by rule (the case types the runbook spans). Rule names are
 * untrusted text and render as text (#9).
 */
import * as React from 'react';

import { Panel } from '@/design-system';
import type { RunbookTrialIncumbentRow, RunbookTrialRuleRow, RunbookTrialView } from '@/lib/types-runbooks';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import { INCUMBENT_LABEL } from './text';

const PAD_L = 'pl-4 xl:pl-5 3xl:pl-6';
const PAD_R = 'pr-4 xl:pr-5 3xl:pr-6';

function NumberCell({ value, last = false }: { value: number; last?: boolean }) {
  return (
    <TableCell density="compact" className={`text-right tabular-nums ${last ? PAD_R : ''}`}>
      {value.toLocaleString()}
    </TableCell>
  );
}

function NumberHead({ children, last = false }: { children: React.ReactNode; last?: boolean }) {
  return (
    <TableHead density="compact" className={`text-right ${last ? PAD_R : ''}`}>
      {children}
    </TableHead>
  );
}

function incumbentName(row: RunbookTrialIncumbentRow, titles: ReadonlyMap<string, string>): string {
  if (row.kind === 'none' || !row.runbook_id) return INCUMBENT_LABEL.none;
  const title = titles.get(row.runbook_id) ?? row.runbook_id;
  const version = row.version != null ? ` v${row.version.toLocaleString()}` : '';
  return row.kind === 'earlier_version' ? `${INCUMBENT_LABEL.earlier_version}${version}` : `${title}${version}`;
}

export function TrialIncumbents({ view, titles }: { view: RunbookTrialView; titles: ReadonlyMap<string, string> }) {
  const rows = view.incumbents ?? [];
  if (!rows.length) return null;
  return (
    <Panel
      as="section"
      title="Compared with what the normal investigation had"
      caption="The guidance each paired case was investigated with"
      padding="none"
      data-trial-incumbents=""
    >
      <div className="overflow-x-auto">
        <Table className="min-w-[34rem]" aria-label="Paired cases by the guidance the normal investigation had">
          <TableHeader>
            <TableRow>
              <TableHead density="compact" className={PAD_L}>
                Guidance
              </TableHead>
              <NumberHead>Paired</NumberHead>
              <NumberHead>Differed</NumberHead>
              <NumberHead>Trial right</NumberHead>
              <NumberHead>Normal right</NumberHead>
              <NumberHead last>Waiting</NumberHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={`${row.kind}:${row.runbook_id ?? ''}:${row.version ?? ''}`} data-trial-incumbent={row.kind}>
                <TableCell density="compact" className={PAD_L}>
                  <span className="block text-sm text-foreground [overflow-wrap:anywhere]">{incumbentName(row, titles)}</span>
                  <span className="block text-xs text-muted-foreground">{INCUMBENT_LABEL[row.kind]}</span>
                </TableCell>
                <NumberCell value={row.paired} />
                <NumberCell value={row.discordant} />
                <NumberCell value={row.trial_right} />
                <NumberCell value={row.normal_right} />
                <NumberCell value={row.waiting} last />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}

export function TrialRules({ rows }: { rows: RunbookTrialRuleRow[] }) {
  if (!rows.length) return null;
  return (
    <Panel as="section" title="By rule" caption="The ten rules with the most paired cases" padding="none" data-trial-rules="">
      <div className="overflow-x-auto">
        <Table className="min-w-[30rem]" aria-label="Paired cases by rule">
          <TableHeader>
            <TableRow>
              <TableHead density="compact" className={PAD_L}>
                Rule
              </TableHead>
              <NumberHead>Paired</NumberHead>
              <NumberHead>Differed</NumberHead>
              <NumberHead>Trial right</NumberHead>
              <NumberHead last>Normal right</NumberHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.rule || '(none)'}>
                <TableCell density="compact" className={`${PAD_L} max-w-[18rem]`}>
                  <span className="block truncate font-mono text-xs text-foreground" title={row.rule}>
                    {row.rule || 'No rule recorded'}
                  </span>
                </TableCell>
                <NumberCell value={row.paired} />
                <NumberCell value={row.discordant} />
                <NumberCell value={row.trial_right} />
                <NumberCell value={row.normal_right} last />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}
