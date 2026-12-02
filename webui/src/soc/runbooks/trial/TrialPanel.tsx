/**
 * The Trial view of a runbook (Round 17), the editor's "Trial" view, loaded lazily (its
 * own chunk: nothing of it reaches the entry or the editor until the view is opened).
 *
 * Laid out like a mature A/B or shadow evaluation: the one reading and the progress first,
 * then the comparison of the same paired cases, where the two differ and the People column
 * beside it, the breakdowns by the guidance the normal investigation had and by rule, the
 * sampled cases (blinded while a case is open), what was left out of the comparison and
 * earlier trials. Every figure explains itself; no composite score; no rate without its n.
 */
import * as React from 'react';

import { Panel, PANEL_GAP } from '@/design-system';
import { cn } from '@/lib/cn';
import type { RunbookTrialSummary, RunbookTrialView } from '@/lib/types-runbooks';

import { formatDay } from '../shared/dates';
import { TrialIncumbents, TrialRules } from './TrialBreakdowns';
import { TrialComparison } from './TrialComparison';
import { TrialDisagreements, TrialPeople } from './TrialDisagreements';
import { TrialReading } from './TrialReading';
import { TrialRecords } from './TrialRecords';
import { explainTrialApart, explainTrialSpend } from './explain';
import { TrialFigure } from './parts';
import { EXCLUSION_LABEL, READING_LABEL, plural, usd } from './text';

export interface TrialPanelProps {
  runbookId: string;
  view: RunbookTrialView;
  /** The signed-in person, so the starter reads "you". */
  username: string | null;
  /** Runbook titles by id, to name the guidance the normal investigation had. */
  titles: ReadonlyMap<string, string>;
  /** Bumped on every refresh of the view. */
  refreshKey: number;
}

/** One line of "Not in the comparison": a count with its explanation, then the words. */
interface ApartLine {
  key: string;
  count: React.ReactNode;
  rest: string;
}

function SeparateFacts({ view }: { view: RunbookTrialView }) {
  const s = view.separate;
  const l = view.lookups;
  const lines: ApartLine[] = [];
  const figure = (title: string, n: number, noun: string, summary: string, caveat: string) => (
    <TrialFigure explanation={explainTrialApart(title, n, summary, caveat)}>{plural(n, noun)}</TrialFigure>
  );
  if (s) {
    if (s.identical_by_construction) {
      const n = s.identical_by_construction;
      lines.push({
        key: 'identical',
        count: figure(
          'Same by construction',
          n,
          'case',
          `${plural(n, 'sampled case')} the router closed on its benign shortcut, before any runbook is read.`,
          'Counted, never investigated again and never stored as records: the runbook could not have changed them.',
        ),
        rest: 'the router closed on its benign shortcut, before any runbook is read: the same by construction, counted at no cost.',
      });
    }
    if (s.not_consulted) {
      const n = s.not_consulted;
      lines.push({
        key: 'not_consulted',
        count: figure(
          'Never read the runbook',
          n,
          'separate investigation',
          `${plural(n, 'separate investigation')} reached a verdict without reading the runbook.`,
          'Left out of the comparison: the version could not have made the difference.',
        ),
        rest: 'never read the runbook.',
      });
    }
    if (s.pending) {
      const n = s.pending;
      lines.push({
        key: 'pending',
        count: figure(
          'Still running',
          n,
          'separate investigation',
          `${plural(n, 'separate investigation')} queued or running now.`,
          'Counted once it ends; one lost to a server restart is left out under its own reason.',
        ),
        rest: 'still running.',
      });
    }
    for (const [reason, n] of Object.entries(s.excluded ?? {})) {
      const label = EXCLUSION_LABEL[reason as keyof typeof EXCLUSION_LABEL] ?? reason;
      const lower = `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
      lines.push({
        key: `excluded:${reason}`,
        count: figure('Left out', n, 'case', `${plural(n, 'sampled case')} left out: ${lower}.`, 'Never scored as left for a person.'),
        rest: `left out: ${lower}.`,
      });
    }
  }
  if (l && l.records) {
    const lookups = l.ok + l.empty + l.partial + l.error + l.not_applicable;
    const whose = l.records === 1 ? 'its' : 'their';
    const parts = [
      `${l.ok.toLocaleString()} returned data`,
      `${l.empty.toLocaleString()} came back empty`,
      `${l.partial.toLocaleString()} partial`,
      `${l.error.toLocaleString()} failed`,
      ...(l.not_applicable ? [`${l.not_applicable.toLocaleString()} did not apply`] : []),
    ];
    lines.push({
      key: 'lookups',
      count: figure(
        'Lookup dry run',
        l.records,
        'case',
        `The trial version's lookups ran read-only on ${plural(l.records, 'case')} the normal investigation sent to a person: ${plural(lookups, 'lookup')} in all.`,
        'Only these counts are kept: never the results, the tables or any log value.',
      ),
      rest: `had a lookup dry run: of ${whose} ${plural(lookups, 'lookup')}, ${parts.join(', ')}. Only these counts are kept.`,
    });
  }
  if (!view.cost_withheld && view.spend_usd != null) {
    lines.push({
      key: 'spend',
      count: <TrialFigure explanation={explainTrialSpend(view.spend_usd)}>{usd(view.spend_usd)}</TrialFigure>,
      rest: 'spent on separate investigations so far, inside the daily AI budget.',
    });
  }
  if (!lines.length) return null;
  return (
    <Panel as="section" title="Not in the comparison" data-trial-separate="">
      <ul className="list-disc space-y-1 pl-5 text-sm text-foreground marker:text-muted-foreground">
        {lines.map((line) => (
          <li key={line.key} data-trial-apart={line.key}>
            {line.count} {line.rest}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function PreviousTrials({ previous }: { previous: RunbookTrialSummary[] }) {
  if (!previous.length) return null;
  return (
    <Panel as="section" title="Earlier trials" count={previous.length} data-trial-previous="">
      <ul className="divide-y divide-border/70 text-sm">
        {previous.map((t) => (
          <li key={t.trial_id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0">
            <span className="text-foreground">
              Trial of v{t.version.toLocaleString()}
              {t.started_at ? `, started ${formatDay(t.started_at)}` : ''}
            </span>
            <span className="text-muted-foreground">
              {t.paired != null ? `${plural(t.paired, 'paired case')} · ` : ''}
              {t.reading ? READING_LABEL[t.reading] : 'No reading'}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function TrialPanel({ runbookId, view, username, titles, refreshKey }: TrialPanelProps) {
  const trial = view.trial;
  if (!trial) {
    return (
      <Panel as="section" title="Trial" data-trial-panel="none">
        <p className="text-sm text-muted-foreground">This runbook has not been in a trial.</p>
      </Panel>
    );
  }
  return (
    <div className={cn('flex min-w-0 flex-col', PANEL_GAP)} data-trial-panel={trial.phase}>
      <TrialReading view={view} username={username} />
      <TrialComparison view={view} version={trial.version} />
      <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
        <TrialDisagreements view={view} />
        <TrialPeople view={view} />
      </div>
      <div className={cn('grid min-w-0 items-start xl:grid-cols-2', PANEL_GAP)}>
        <TrialIncumbents view={view} titles={titles} />
        <TrialRules rows={view.per_rule ?? []} />
      </div>
      <TrialRecords runbookId={runbookId} trialId={trial.trial_id} costWithheld={view.cost_withheld} refreshKey={refreshKey} />
      <SeparateFacts view={view} />
      <PreviousTrials previous={view.previous ?? []} />
    </div>
  );
}

export default TrialPanel;
