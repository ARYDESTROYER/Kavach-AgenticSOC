/**
 * The comparison (Round 17): what Agentic SOC would do with the same paired cases, the
 * normal investigation beside the investigation with this version. Every figure has its
 * explanation, naming its measure, its arm and both numbers; a share shows its rate and
 * Wilson interval only from 30 cases, never a rate
 * without its n. Cost needs `cost:view` (the server sends none otherwise).
 */
import { Panel } from '@/design-system';
import type { Explanation } from '@/lib/explain/types';
import type { RunbookTrialArm, RunbookTrialShare, RunbookTrialView } from '@/lib/types-runbooks';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/table';

import { explainTrialMedian, explainTrialMissed, explainTrialShare } from './explain';
import { TrialFigure } from './parts';
import { money, secondsText, shareText } from './text';

interface Row {
  key: string;
  label: string;
  help: string;
  cell: (arm: RunbookTrialArm, armLabel: string, isTrial: boolean) => { text: string; explanation: Explanation | null };
}

/** A share row: the explanation names the measure, the arm and both numbers. */
function share(key: keyof RunbookTrialArm, measure: string, counted: string, of: string) {
  return (arm: RunbookTrialArm, armLabel: string) => {
    const value = arm[key] as RunbookTrialShare;
    return {
      text: shareText(value),
      explanation: explainTrialShare(value, { measure, arm: armLabel, counted, of }, `trial_${key}`),
    };
  };
}

const ROWS: readonly Row[] = [
  {
    key: 'would_close',
    label: 'Would close automatically',
    help: 'What the close policy would do with the verdict, run offline.',
    cell: share('would_close', 'Would close automatically', 'Would close', 'Paired cases'),
  },
  {
    key: 'would_escalate',
    label: 'Would escalate',
    help: 'Sent up the escalation path.',
    cell: share('would_escalate', 'Would escalate', 'Would escalate', 'Paired cases'),
  },
  {
    key: 'left_for_person',
    label: 'Left for a person',
    help: 'Neither closed nor escalated.',
    cell: share('left_for_person', 'Left for a person', 'Left for a person', 'Paired cases'),
  },
  {
    key: 'agreed_with_people',
    label: 'Agreed with people',
    help: 'Same verdict as people’s classification, on the classified cases only.',
    cell: share('agreed_with_people', 'Agreed with people', 'Same verdict as people', 'Classified cases'),
  },
  {
    key: 'right_calls',
    label: 'Right calls',
    help: 'Closed a false positive, or did not close a threat.',
    cell: share('right_calls', 'Right calls', 'Right calls', 'Classified cases'),
  },
  {
    key: 'missed_threats',
    label: 'Missed threats',
    help: 'Would close a case people confirmed as a threat.',
    cell: (arm, armLabel, isTrial) => ({
      text: arm.missed_threats.toLocaleString(),
      explanation: explainTrialMissed(arm, armLabel, isTrial),
    }),
  },
];

export function TrialComparison({ view, version }: { view: RunbookTrialView; version: number }) {
  const normal = view.normal;
  const trial = view.with_trial;
  if (!normal || !trial) return null;
  const trialLabel = `With v${version.toLocaleString()} (trial)`;
  const rows: Row[] = [...ROWS];
  if (!view.cost_withheld) {
    rows.push({
      key: 'median_cost',
      label: 'Median cost per case',
      help: 'What each investigation cost, as the ledger recorded it.',
      cell: (arm, armLabel) => ({ text: money(arm.median_cost_usd), explanation: explainTrialMedian(arm, 'cost', armLabel) }),
    });
  }
  rows.push({
    key: 'median_seconds',
    label: 'Median time to a verdict',
    help: 'From the start of the investigation to its verdict.',
    cell: (arm, armLabel) => ({ text: secondsText(arm.median_seconds), explanation: explainTrialMedian(arm, 'seconds', armLabel) }),
  });
  const paired = normal.would_close.of;
  return (
    <Panel
      as="section"
      title="Comparison"
      caption={`${paired.toLocaleString()} paired ${paired === 1 ? 'case' : 'cases'}, the same cases in both columns`}
      padding="none"
      data-trial-comparison=""
    >
      <div className="overflow-x-auto">
        {/* On a phone the three columns fit without scrolling: the help line under each
            measure gives way (each figure still explains itself). */}
        <Table className="w-full sm:min-w-[36rem]" aria-label="What Agentic SOC would do with the paired cases">
          <TableHeader>
            <TableRow>
              <TableHead density="compact" className="w-[40%] pl-4 xl:pl-5 3xl:pl-6">
                Measure
              </TableHead>
              <TableHead density="compact">Normal investigation</TableHead>
              <TableHead density="compact" className="pr-4 xl:pr-5 3xl:pr-6">
                {trialLabel}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const a = row.cell(normal, 'normal investigation', false);
              const b = row.cell(trial, `trial (v${version.toLocaleString()})`, true);
              const differs = a.text !== b.text;
              return (
                <TableRow key={row.key} data-trial-row={row.key}>
                  <TableCell density="compact" className="pl-4 align-top xl:pl-5 3xl:pl-6">
                    <span className="block text-sm text-foreground">{row.label}</span>
                    <span className="hidden text-xs text-muted-foreground sm:block">{row.help}</span>
                  </TableCell>
                  <TableCell density="compact" className="align-top text-sm">
                    <TrialFigure explanation={a.explanation}>{a.text}</TrialFigure>
                  </TableCell>
                  <TableCell density="compact" className="pr-4 align-top text-sm xl:pr-5 3xl:pr-6">
                    <TrialFigure explanation={b.explanation} className={differs ? 'font-semibold text-foreground' : undefined}>
                      {b.text}
                    </TrialFigure>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}
