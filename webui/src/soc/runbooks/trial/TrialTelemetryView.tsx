/**
 * The telemetry sub-views of the Trial view (Round 19 TRIAL, SPEC §5.2): Outcomes, Breakdowns,
 * Over time and Sample and spend, one lazy chunk (the charts live here, never in the editor's
 * chunk). They share one read of `GET .../trial/telemetry`, held by the Trial view. Loading,
 * an error with Retry (the last figures kept) and row-level scope are said here once.
 */
import { Callout, Panel } from '@/design-system';
import { LoadingState } from '@/design-system';
import type { RunbookTrialView } from '@/lib/types-runbooks';
import { Button } from '@/ui/button';

import { TrialBreakdownsView } from './TrialBreakdownsView';
import { TrialOutcomes } from './TrialOutcomes';
import { TrialOverTime } from './TrialOverTime';
import type { TrialCaseFilters } from './TrialRecords';
import { TrialSample } from './TrialSample';
import { TRIAL_SCOPE_TEXT, type TrialTab } from './text';
import type { TrialTelemetryState } from './useTrialTelemetry';

export interface TrialTelemetryViewProps {
  tab: Exclude<TrialTab, 'overview' | 'cases'> | TrialTab;
  state: TrialTelemetryState;
  view: RunbookTrialView;
  titles: ReadonlyMap<string, string>;
  onShowCases: (filters: TrialCaseFilters) => void;
  stepTitles?: ReadonlyMap<string, string>;
}

export function TrialTelemetryView({ tab, state, view, onShowCases, stepTitles }: TrialTelemetryViewProps) {
  const t = state.telemetry;
  if (state.status === 'scope') {
    return (
      <Panel as="section" title="Trial figures">
        <p className="text-sm text-muted-foreground">{TRIAL_SCOPE_TEXT}</p>
      </Panel>
    );
  }
  if (!t) {
    if (state.status === 'error') {
      return (
        <Callout
          intent="error"
          role="alert"
          title="The trial figures could not be read"
          action={
            <Button type="button" variant="outline" size="sm" onClick={state.reload}>
              Retry
            </Button>
          }
        >
          {state.error ?? 'The trial figures could not be read right now.'}
        </Callout>
      );
    }
    return (
      <Panel as="section" title="Trial figures">
        <LoadingState label="Reading the trial figures" />
      </Panel>
    );
  }
  return (
    <div className="space-y-4" data-trial-telemetry={tab}>
      {state.status === 'error' ? (
        <Callout
          intent="error"
          role="alert"
          title="The trial figures could not be read again"
          action={
            <Button type="button" variant="outline" size="sm" onClick={state.reload}>
              Retry
            </Button>
          }
        >
          {`${state.error ?? 'The trial figures could not be read right now.'} The figures below are the last ones read.`}
        </Callout>
      ) : null}
      {tab === 'outcomes' ? <TrialOutcomes t={t} onShowCases={onShowCases} /> : null}
      {tab === 'breakdowns' ? <TrialBreakdownsView t={t} onShowCases={onShowCases} stepTitles={stepTitles} /> : null}
      {tab === 'over_time' ? <TrialOverTime t={t} /> : null}
      {tab === 'sample' ? <TrialSample t={t} view={view} /> : null}
    </div>
  );
}

export default TrialTelemetryView;
