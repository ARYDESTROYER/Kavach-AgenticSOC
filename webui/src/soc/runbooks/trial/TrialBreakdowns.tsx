/**
 * The breakdowns of a trial (Round 17): by the guidance the normal investigation had (no
 * runbook, an earlier version of this runbook, or another runbook: the "compared with what"
 * the operator asked about) and by rule (the case types the runbook spans). Every count
 * explains itself. From `sm` up each is a table in a named, focusable scroll region; on a
 * phone each group is a short stacked list instead, so no column is cut off and nothing
 * scrolls sideways. Rule names are untrusted text and render as text (#9).
 */
import * as React from 'react';

import { Panel } from '@/design-system';
import type { RunbookTrialIncumbentRow, RunbookTrialRuleRow, RunbookTrialView } from '@/lib/types-runbooks';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import { explainTrialGroupCell } from './explain';
import { TrialFigure } from './parts';
import { INCUMBENT_LABEL } from './text';

const PAD_L = 'pl-4 xl:pl-5 3xl:pl-6';
const PAD_R = 'pr-4 xl:pr-5 3xl:pr-6';

/**
 * Round 19 (D31): the Round 17 Waiting column is Hidden. A row's answer columns count only the
 * paired cases that can be shown; Hidden counts the ones still open or in review.
 */
type GroupColumn = 'paired' | 'discordant' | 'trial_right' | 'normal_right' | 'hidden';
type GroupRow = { paired: number; discordant: number; trial_right: number; normal_right: number; waiting?: number; blinded?: number };

function columnValue(column: GroupColumn, row: GroupRow): number {
  return column === 'hidden' ? (row.blinded ?? 0) : row[column];
}

/** One count of a group, with its explanation (hover line, click panel). */
function NumberCell({ column, group, row, last = false }: { column: GroupColumn; group: string; row: GroupRow; last?: boolean }) {
  const value = columnValue(column, row);
  return (
    <TableCell density="compact" className={`text-right tabular-nums ${last ? PAD_R : ''}`}>
      <TrialFigure explanation={explainTrialGroupCell(column, group, row)}>{value.toLocaleString()}</TrialFigure>
    </TableCell>
  );
}

const COLUMN_LABEL: Readonly<Record<GroupColumn, string>> = {
  paired: 'Paired',
  discordant: 'Differed',
  trial_right: 'Trial right',
  normal_right: 'Normal right',
  hidden: 'Hidden',
};

const INCUMBENT_COLUMNS: readonly GroupColumn[] = ['paired', 'hidden', 'discordant', 'trial_right', 'normal_right'];
const RULE_COLUMNS: readonly GroupColumn[] = ['paired', 'hidden', 'discordant', 'trial_right', 'normal_right'];

/** One group on a phone: its name, then each count with its explanation. */
function GroupItem({
  name,
  kind = null,
  group,
  row,
  columns,
  mono = false,
}: {
  name: string;
  kind?: string | null;
  group: string;
  row: GroupRow;
  columns: readonly GroupColumn[];
  mono?: boolean;
}) {
  return (
    <li className="space-y-2 px-4 py-3" data-trial-group-item="">
      <div className="min-w-0">
        <p className={mono ? 'truncate font-mono text-xs text-foreground' : 'text-sm text-foreground'} title={mono ? name : undefined}>
          {name}
        </p>
        {kind ? <p className="text-xs text-muted-foreground">{kind}</p> : null}
      </div>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-2">
        {columns.map((column) => {
          const value = columnValue(column, row);
          return (
            <div key={column} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{COLUMN_LABEL[column]}</dt>
              <dd className="text-sm text-foreground">
                <TrialFigure explanation={explainTrialGroupCell(column, group, row)}>{value.toLocaleString()}</TrialFigure>
              </dd>
            </div>
          );
        })}
      </dl>
    </li>
  );
}

function NumberHead({ children, last = false }: { children: React.ReactNode; last?: boolean }) {
  return (
    <TableHead density="compact" className={`text-right ${last ? PAD_R : ''}`}>
      {children}
    </TableHead>
  );
}

/**
 * The guidance in one line ("No runbook", "This runbook, v1"), or a runbook's title and
 * version over "Another runbook": the kind is said once, never twice.
 */
function incumbentName(row: RunbookTrialIncumbentRow, titles: ReadonlyMap<string, string>): { name: string; kind: string | null } {
  if (row.kind === 'none' || !row.runbook_id) return { name: INCUMBENT_LABEL.none, kind: null };
  const version = row.version != null ? ` v${row.version.toLocaleString()}` : '';
  if (row.kind === 'earlier_version') return { name: `This runbook,${version || ' an earlier version'}`, kind: null };
  const title = titles.get(row.runbook_id) ?? row.runbook_id;
  return { name: `${title}${version}`, kind: INCUMBENT_LABEL.other_runbook };
}

/** The group a count belongs to, as its explanation names it. */
function incumbentGroup(row: RunbookTrialIncumbentRow, name: string): string {
  if (row.kind === 'none' || !row.runbook_id) return 'where the normal investigation had no runbook';
  return `where the normal investigation had ${name}`;
}

export function TrialIncumbents({ view, titles }: { view: RunbookTrialView; titles: ReadonlyMap<string, string> }) {
  const rows = view.incumbents ?? [];
  if (!rows.length) return null;
  const named = rows.map((row) => {
    const { name, kind } = incumbentName(row, titles);
    return { row, name, kind, group: incumbentGroup(row, name), key: `${row.kind}:${row.runbook_id ?? ''}:${row.version ?? ''}` };
  });
  return (
    <Panel
      as="section"
      title="Compared with what the normal investigation had"
      caption="The guidance each paired case was investigated with. Answers count only cases that are classified, or closed with no review pending."
      padding="none"
      data-trial-incumbents=""
    >
      {/* From sm up: the table, its wrapper a named, focusable scroll region (axe
          scrollable-region-focusable) for the widths where it still has to scroll. */}
      <div className="hidden sm:block">
        <Table
          className="min-w-[34rem]"
          aria-label="Paired cases by the guidance the normal investigation had"
          scrollLabel="Paired cases by guidance, scrolls sideways"
        >
          <TableHeader>
            <TableRow>
              <TableHead density="compact" className={PAD_L}>
                Guidance
              </TableHead>
              <NumberHead>Paired</NumberHead>
              <NumberHead>Hidden</NumberHead>
              <NumberHead>Differed</NumberHead>
              <NumberHead>Trial right</NumberHead>
              <NumberHead last>Normal right</NumberHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {named.map(({ row, name, kind, group, key }) => (
              <TableRow key={key} data-trial-incumbent={row.kind}>
                <TableCell density="compact" className={PAD_L}>
                  <span className="block text-sm text-foreground [overflow-wrap:anywhere]">{name}</span>
                  {kind ? <span className="block text-xs text-muted-foreground">{kind}</span> : null}
                </TableCell>
                <NumberCell column="paired" group={group} row={row} />
                <NumberCell column="hidden" group={group} row={row} />
                <NumberCell column="discordant" group={group} row={row} />
                <NumberCell column="trial_right" group={group} row={row} />
                <NumberCell column="normal_right" group={group} row={row} last />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {/* On a phone: one short stacked list per group. */}
      <ul className="divide-y divide-border/70 sm:hidden" aria-label="Paired cases by the guidance the normal investigation had">
        {named.map(({ row, name, kind, group, key }) => (
          <GroupItem key={key} name={name} kind={kind} group={group} row={row} columns={INCUMBENT_COLUMNS} />
        ))}
      </ul>
    </Panel>
  );
}

export function TrialRules({ rows }: { rows: RunbookTrialRuleRow[] }) {
  if (!rows.length) return null;
  const groupOf = (row: RunbookTrialRuleRow) => (row.rule ? `for rule ${row.rule}` : 'with no rule recorded');
  return (
    <Panel
      as="section"
      title="By rule"
      caption="The ten rules with the most paired cases. Answers count only cases that are classified, or closed with no review pending."
      padding="none"
      data-trial-rules=""
    >
      <div className="hidden sm:block">
        <Table className="min-w-[34rem]" aria-label="Paired cases by rule" scrollLabel="Paired cases by rule, scrolls sideways">
          <TableHeader>
            <TableRow>
              <TableHead density="compact" className={PAD_L}>
                Rule
              </TableHead>
              <NumberHead>Paired</NumberHead>
              <NumberHead>Hidden</NumberHead>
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
                <NumberCell column="paired" group={groupOf(row)} row={row} />
                <NumberCell column="hidden" group={groupOf(row)} row={row} />
                <NumberCell column="discordant" group={groupOf(row)} row={row} />
                <NumberCell column="trial_right" group={groupOf(row)} row={row} />
                <NumberCell column="normal_right" group={groupOf(row)} row={row} last />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y divide-border/70 sm:hidden" aria-label="Paired cases by rule">
        {rows.map((row) => (
          <GroupItem
            key={row.rule || '(none)'}
            name={row.rule || 'No rule recorded'}
            group={groupOf(row)}
            row={row}
            columns={RULE_COLUMNS}
            mono
          />
        ))}
      </ul>
    </Panel>
  );
}
