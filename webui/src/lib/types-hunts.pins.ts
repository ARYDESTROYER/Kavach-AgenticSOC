/**
 * Compile-time pins of the Round 20 hunting mirrors (`types-hunts.ts`) to the generated
 * OpenAPI contract, in the pattern of `types-contract-pins.ts`. Type-only and imported by
 * nothing: it costs the bundle nothing, and `tsc --noEmit` fails here the moment a model in
 * `backend/app/models_hunts.py` gains, loses or renames a field or changes a vocabulary
 * while its mirror was not updated with it.
 */
import type { components } from './api-types.gen';
import type { ChatResponse } from './types';
import type * as H from './types-hunts';
import type { HuntCodeOutcome, HuntDataGap, HuntHypothesis, HuntOutcome, HuntState } from './types-hunts';
import type { NotificationTriggers, Preferences } from './types';

type S = components['schemas'];
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
type SameFields<M, K extends keyof S> = Equal<keyof M, keyof S[K]>;

export type HuntPins = [
  Expect<SameFields<HuntHypothesis, 'HuntHypothesis'>>,
  Expect<SameFields<HuntDataGap, 'HuntDataGap'>>,
  Expect<SameFields<HuntCodeOutcome, 'HuntCodeOutcome'>>,
  Expect<SameFields<HuntOutcome, 'HuntOutcome'>>,
  Expect<Equal<HuntState, S['HuntOutcome']['state']>>,
  Expect<Equal<HuntState, S['HuntCodeOutcome']['state']>>,
  Expect<Equal<NonNullable<ChatResponse['hunt']>, HuntOutcome>>,
  Expect<Equal<'hunt' extends keyof S['ChatResponse'] ? true : false, true>>,
  // Part 2: the daily event review's served shapes and the plan.
  Expect<SameFields<H.HuntActiveRun, 'HuntActiveRun'>>,
  Expect<SameFields<H.HuntActiveRunView, 'HuntActiveRunView'>>,
  Expect<SameFields<H.HuntAiNote, 'HuntAiNote'>>,
  Expect<SameFields<H.HuntCandidate, 'HuntCandidate'>>,
  Expect<SameFields<H.HuntCandidateComponent, 'HuntCandidateComponent'>>,
  Expect<SameFields<H.HuntDayRecord, 'HuntDayRecord'>>,
  Expect<SameFields<H.HuntEntity, 'HuntEntity'>>,
  Expect<SameFields<H.HuntEventRef, 'HuntEventRef'>>,
  Expect<SameFields<H.HuntFeedRef, 'HuntFeedRef'>>,
  Expect<SameFields<H.HuntLastTest, 'HuntLastTest'>>,
  Expect<SameFields<H.HuntLead, 'HuntLead'>>,
  Expect<SameFields<H.HuntLeadScore, 'HuntLeadScore'>>,
  Expect<SameFields<H.HuntMissingFields, 'HuntMissingFields'>>,
  Expect<SameFields<H.HuntNextFire, 'HuntNextFire'>>,
  Expect<SameFields<H.HuntPlanPreview, 'HuntPlanPreview'>>,
  Expect<SameFields<H.HuntPlanReads, 'HuntPlanReads'>>,
  Expect<SameFields<H.HuntQueryText, 'HuntQueryText'>>,
  Expect<SameFields<H.HuntRandomReview, 'HuntRandomReview'>>,
  Expect<SameFields<H.HuntReadsUsed, 'HuntReadsUsed'>>,
  Expect<SameFields<H.HuntReport, 'HuntReport'>>,
  Expect<SameFields<H.HuntReportPlan, 'HuntReportPlan'>>,
  Expect<SameFields<H.HuntReportSummary, 'HuntReportSummary'>>,
  Expect<SameFields<H.HuntReportsPage, 'HuntReportsPage'>>,
  Expect<SameFields<H.HuntRunStarted, 'HuntRunStarted'>>,
  Expect<SameFields<H.HuntScheduleState, 'HuntScheduleState'>>,
  Expect<SameFields<H.HuntScoreComponent, 'HuntScoreComponent'>>,
  Expect<SameFields<H.HuntSlotResult, 'HuntSlotResult'>>,
  Expect<SameFields<H.HuntSourceFailure, 'HuntSourceFailure'>>,
  Expect<SameFields<H.HuntSourceReadiness, 'HuntSourceReadiness'>>,
  Expect<SameFields<H.HuntSourceScope, 'HuntSourceScope'>>,
  Expect<SameFields<H.HuntStratum, 'HuntStratum'>>,
  Expect<SameFields<H.HuntSuppressedCounts, 'HuntSuppressedCounts'>>,
  Expect<SameFields<H.HuntTelemetryFinding, 'HuntTelemetryFinding'>>,
  Expect<SameFields<H.HuntWindow, 'HuntWindow'>>,
  Expect<SameFields<H.HuntingConfig, 'HuntingConfig'>>,
  Expect<SameFields<H.HuntingLeadCaps, 'HuntingLeadCaps'>>,
  Expect<SameFields<H.HuntingSchedule, 'HuntingSchedule'>>,
  Expect<SameFields<H.HuntingSlots, 'HuntingSlots'>>,
  Expect<SameFields<H.HuntingSpend, 'HuntingSpend'>>,
  Expect<SameFields<H.HuntingWatchEntry, 'HuntingWatchEntry'>>,
  Expect<Equal<NonNullable<H.HuntReport['state']>, S['HuntReport']['state']>>,
  Expect<Equal<NonNullable<H.HuntSlotResult['outcome']>, S['HuntSlotResult']['outcome']>>,
  Expect<Equal<H.HuntDayRecord['state'], S['HuntDayRecord']['state']>>,
  // Part 2, items 5 to 7: leads, suppressions, report rows and metrics.
  Expect<SameFields<H.HuntLeadRow, 'HuntLeadRow'>>,
  Expect<SameFields<H.HuntLeadsPage, 'HuntLeadsPage'>>,
  Expect<SameFields<H.HuntPromoted, 'HuntPromoted'>>,
  Expect<SameFields<H.HuntInvestigateStarted, 'HuntInvestigateStarted'>>,
  Expect<SameFields<H.HuntReportRow, 'HuntReportRow'>>,
  Expect<SameFields<H.HuntReportRows, 'HuntReportRows'>>,
  Expect<SameFields<H.HuntSuppression, 'HuntSuppression'>>,
  Expect<SameFields<H.HuntSuppressionsPage, 'HuntSuppressionsPage'>>,
  Expect<SameFields<H.HuntMetrics, 'HuntMetrics'>>,
  Expect<SameFields<H.HuntMethodMetrics, 'HuntMethodMetrics'>>,
  Expect<SameFields<H.HuntPercentiles, 'HuntPercentiles'>>,
  Expect<Equal<NonNullable<H.HuntLead['state']>, S['HuntLead']['state']>>,
  Expect<Equal<NonNullable<H.HuntLeadRow['grade']>, NonNullable<S['HuntLeadRow']['grade']>>>,
  Expect<Equal<H.HuntSuppression['method'], S['HuntSuppression']['method']>>,
  Expect<Equal<H.HuntReportRow['status'], S['HuntReportRow']['status']>>,
  Expect<Equal<NonNullable<Preferences['hunting']>, H.HuntingConfig>>,
  Expect<Equal<'on_daily_review' extends keyof NotificationTriggers ? true : false, true>>,
];
