/**
 * Runbook trials: the explanations behind every figure of the Trial view (Round 17).
 *
 * Pure builders over the server's figures (`GET /api/runbooks/{id}/trial`): the Explain kit
 * renders them and computes nothing. A share shows its rate and Wilson interval only from
 * its minimum (30 cases), never a rate below it; the reading lists every rule it checks, in
 * order, with the numbers it compared; the paired test is `explainMcNemar`, pinned to the
 * server by `explain.contract.json`. Every value is plain text (#9).
 */
import { explainMcNemar, explainWilson } from '@/lib/explain/builders';
import type { Explanation, ExplanationStep } from '@/lib/explain/types';
import type {
  RunbookTrialArm,
  RunbookTrialDisagreements,
  RunbookTrialPeople,
  RunbookTrialReadingView,
  RunbookTrialShare,
  RunbookTrialTest,
} from '@/lib/types-runbooks';

import { READING_LABEL, money, percent, plural, secondsText } from './text';

/** The fixed constants of the reading (`engine/runbook_trial_stats.py`), never settings. */
export const TRIAL_MIN_PAIRS = 30;
export const TRIAL_MIN_CLASSIFIED_DISAGREEMENTS = 10;
export const TRIAL_MAX_WAITING_SHARE = 0.2;

/** What one share counts, so its explanation names the measure, the arm and both numbers. */
export interface TrialShareSubject {
  /** The measure, for example "Would close automatically". */
  measure: string;
  /** The arm, for example "normal investigation" or "trial (v2)". */
  arm: string;
  /** The counted input, for example "Would close". */
  counted: string;
  /** What it is counted of, for example "Paired cases". */
  of: string;
}

/**
 * One share of the comparison, for example "Would close automatically, normal
 * investigation: 32 of 33 paired cases". From its minimum, the rate and its Wilson 95%
 * interval with the arithmetic; below it the counts and why no rate is shown.
 */
export function explainTrialShare(share: RunbookTrialShare, subject: TrialShareSubject, metric: string): Explanation {
  const counted = `${share.count.toLocaleString()} of ${share.of.toLocaleString()}`;
  const title = `${subject.measure}, ${subject.arm}`;
  const lead = `${title}: ${counted} ${subject.of.toLowerCase()}`;
  const inputs = [
    { key: 'count', label: subject.counted, value: share.count.toLocaleString(), source: 'This trial' },
    { key: 'of', label: subject.of, value: share.of.toLocaleString(), source: 'This trial' },
  ];
  if (share.rate == null || share.of < share.minimum) {
    return {
      metric,
      title,
      value: share.count,
      display: counted,
      summary: `${lead}. A rate and its interval are shown from ${share.minimum.toLocaleString()} cases.`,
      formula: `${subject.counted.toLowerCase()} of ${subject.of.toLowerCase()}`,
      inputs,
      steps: [],
      provenance: 'server_computed',
      caveats: [`No rate is shown below ${share.minimum.toLocaleString()} cases, where it would swing with every case.`],
    };
  }
  const wilson = explainWilson(share.count, share.of);
  const interval = share.interval;
  const steps: ExplanationStep[] = [
    { label: 'Share', expression: `${share.count.toLocaleString()} / ${share.of.toLocaleString()} x 100`, result: percent(share.rate) },
    ...(wilson?.steps ?? []),
  ];
  return {
    metric,
    title,
    value: share.rate,
    display: `${counted} · ${percent(share.rate)}`,
    summary: interval
      ? `${lead} = ${percent(share.rate)}, 95% interval ${percent(interval[0])} to ${percent(interval[1])}.`
      : `${lead} = ${percent(share.rate)}.`,
    formula: `${subject.counted.toLowerCase()} / ${subject.of.toLowerCase()} x 100, with the Wilson 95% interval`,
    inputs,
    steps,
    rounding: 'The percentage is shown with at most one decimal; interval bounds are rounded to 4 decimals.',
    provenance: 'server_computed',
    caveats: ['The figure describes the trial’s sampled cases only.'],
  };
}

/** A count the server computed for this trial, with its inputs and arithmetic. */
function trialCount(input: {
  metric: string;
  title: string;
  value: number;
  display?: string;
  summary: string;
  formula: string;
  inputs: Array<[label: string, value: number | string, source?: string]>;
  steps?: ExplanationStep[];
  caveats?: string[];
}): Explanation {
  return {
    metric: input.metric,
    title: input.title,
    value: input.value,
    display: input.display ?? input.value.toLocaleString(),
    summary: input.summary,
    formula: input.formula,
    inputs: input.inputs.map(([label, value, source], i) => ({
      key: `in${i}`,
      label,
      value: typeof value === 'number' ? value.toLocaleString() : value,
      source: source ?? 'This trial',
    })),
    steps: input.steps ?? [],
    provenance: 'server_computed',
    caveats: input.caveats ?? [],
  };
}

/** Missed threats of one arm: would close a case people confirmed as a threat. */
export function explainTrialMissed(arm: RunbookTrialArm, armLabel: string, isTrial: boolean): Explanation {
  const classified = arm.agreed_with_people.of;
  const n = arm.missed_threats;
  return trialCount({
    metric: `trial_missed_threats_${isTrial ? 'trial' : 'normal'}`,
    title: `Missed threats, ${armLabel}`,
    value: n,
    summary: `Missed threats, ${armLabel}: ${plural(n, 'case')} of the ${plural(classified, 'classified paired case')} would be closed automatically although people confirmed a threat.`,
    formula: 'count of classified paired cases where the action is close and people confirmed a threat',
    inputs: [
      ['Would close a confirmed threat', n],
      ['Classified paired cases', classified],
    ],
    caveats: [
      'Only a classified case can count: an unclassified case is never counted as missed.',
      ...(isTrial ? ['One threat the trial alone would close puts the reading at Trial behind at once.'] : []),
    ],
  });
}

/** The disagreement figures (where the two arms would act differently). */
export function explainTrialDisagreement(
  kind: 'discordant' | 'trial_right' | 'normal_right' | 'waiting' | 'reviews',
  d: RunbookTrialDisagreements,
): Explanation {
  const classified = d.trial_right + d.normal_right;
  const classifiedStep: ExplanationStep = {
    label: 'Classified disagreements',
    expression: `${d.normal_right.toLocaleString()} normal right + ${d.trial_right.toLocaleString()} trial right`,
    result: classified.toLocaleString(),
  };
  switch (kind) {
    case 'discordant':
      return trialCount({
        metric: 'trial_discordant',
        title: 'Would act differently',
        value: d.discordant,
        summary: `${d.discordant.toLocaleString()} of ${plural(d.paired, 'paired case')}: one would close the case automatically and the other would not.`,
        formula: 'count of paired cases where exactly one of the two would close',
        inputs: [
          ['Paired cases', d.paired],
          ['Would act differently', d.discordant],
        ],
        caveats: ['Would escalate and Left for a person count as the same action here: neither closes the case.'],
      });
    case 'trial_right':
    case 'normal_right': {
      const trial = kind === 'trial_right';
      const value = trial ? d.trial_right : d.normal_right;
      return trialCount({
        metric: `trial_${kind}`,
        title: trial ? 'Trial made the right call' : 'Normal made the right call',
        value,
        summary: `${value.toLocaleString()} of the ${plural(classified, 'classified disagreement')}: the ${trial ? 'trial' : 'normal investigation'} closed a false positive, or did not close a threat.`,
        formula: 'count of classified disagreements where this path’s action matched people’s classification',
        inputs: [
          ['Would act differently', d.discordant],
          ['Classified by people', classified],
          [trial ? 'Trial right' : 'Normal right', value],
        ],
        steps: [classifiedStep],
        caveats: ['In a disagreement exactly one of the two is right once people classify the case.'],
      });
    }
    case 'waiting':
      return trialCount({
        metric: 'trial_waiting',
        title: 'Waiting for a classification',
        value: d.waiting,
        summary: `${plural(d.waiting, 'disagreement')} not classified yet that can still be: the case is open, or a review of it is pending.`,
        formula: 'would act differently - classified - can no longer be classified',
        inputs: [
          ['Would act differently', d.discordant],
          ['Classified by people', classified],
          ['Closed and no longer classifiable', d.unlabelled],
        ],
        steps: [
          classifiedStep,
          {
            label: 'Waiting',
            expression: `${d.discordant.toLocaleString()} - ${classified.toLocaleString()} - ${d.unlabelled.toLocaleString()}`,
            result: d.waiting.toLocaleString(),
          },
        ],
        caveats: ['The reading waits while more than one in five disagreements is waiting.'],
      });
    case 'reviews':
    default:
      return trialCount({
        metric: 'trial_reviews',
        title: 'Reviews requested',
        value: d.reviews_requested,
        summary: `${plural(d.reviews_requested, 'blind review')} asked in the auto-close review, each for a disagreement the normal investigation closed automatically and the trial would not have.`,
        formula: 'count of disagreements with a review request',
        inputs: [
          ['Would act differently', d.discordant],
          ['Reviews requested', d.reviews_requested],
        ],
        caveats: [
          'The reviewer is not told why the case was picked, and classifies it before seeing either AI answer.',
          'Capped per day by Settings, apart from the random auto-close review sample.',
        ],
      });
  }
}

/** A People figure: how people classified the cases the normal investigation sent them. */
export function explainTrialPeople(kind: 'false_positive' | 'threat' | 'resolve', people: RunbookTrialPeople): Explanation | null {
  if (kind === 'resolve') {
    if (people.median_resolve_seconds == null) return null;
    const display = secondsText(people.median_resolve_seconds);
    return trialCount({
      metric: 'trial_people_resolve',
      title: 'Median time to resolve',
      value: people.median_resolve_seconds,
      display,
      summary: `Median time from a case's creation to its first close or resolve, over ${plural(people.resolved, 'resolved case')} the normal investigation sent to a person: ${display}.`,
      formula: 'the middle value of the resolved cases, sorted (the mean of the two middle values for an even count)',
      inputs: [
        ['Sent to a person', people.cases],
        ['Resolved', people.resolved],
      ],
      caveats: ['A comparison, not a cause: these are people’s times on the normal path, without this runbook.'],
    });
  }
  const fp = kind === 'false_positive';
  const value = fp ? people.false_positive : people.threat;
  return trialCount({
    metric: `trial_people_${kind}`,
    title: fp ? 'False positives' : 'Threats',
    value,
    summary: `People classified ${value.toLocaleString()} of the ${plural(people.classified, 'classified case')} the normal investigation sent to them as ${fp ? (value === 1 ? 'a false positive' : 'false positives') : value === 1 ? 'a threat' : 'threats'}.`,
    formula: 'count of the classified cases sent to a person with this classification',
    inputs: [
      ['Sent to a person', people.cases],
      ['Classified', people.classified],
      ['False positives', people.false_positive],
      ['Threats', people.threat],
    ],
    steps: [
      {
        label: 'Classified',
        expression: `${people.false_positive.toLocaleString()} + ${people.threat.toLocaleString()}`,
        result: people.classified.toLocaleString(),
      },
    ],
    caveats: ['Only a confirmed classification counts; a model-derived disposition never does.'],
  });
}

/** One count of a breakdown table (by the guidance the normal investigation had, or by rule). */
export function explainTrialGroupCell(
  column: 'paired' | 'discordant' | 'trial_right' | 'normal_right' | 'waiting' | 'hidden',
  group: string,
  row: { paired: number; discordant: number; trial_right: number; normal_right: number; waiting?: number; blinded?: number },
): Explanation {
  const classified = row.trial_right + row.normal_right;
  const value = column === 'waiting' ? (row.waiting ?? 0) : column === 'hidden' ? (row.blinded ?? 0) : row[column];
  const titles = {
    paired: 'Paired',
    discordant: 'Differed',
    trial_right: 'Trial right',
    normal_right: 'Normal right',
    waiting: 'Waiting',
    hidden: 'Hidden',
  } as const;
  const summaries = {
    paired: `${plural(value, 'paired case')} ${group}.`,
    discordant: `${value.toLocaleString()} of ${plural(row.paired, 'paired case')} ${group}: one would close the case automatically and the other would not.`,
    trial_right: `${value.toLocaleString()} of the ${plural(classified, 'classified disagreement')} ${group}: the trial closed a false positive, or did not close a threat.`,
    normal_right: `${value.toLocaleString()} of the ${plural(classified, 'classified disagreement')} ${group}: the normal investigation closed a false positive, or did not close a threat.`,
    waiting: `${value.toLocaleString()} of the ${plural(row.discordant, 'disagreement')} ${group} are not classified yet and can still be.`,
    hidden: `${value.toLocaleString()} of ${plural(row.paired, 'paired case')} ${group} are hidden while open or in review; the answer columns count only the others.`,
  } as const;
  const formulas = {
    paired: 'count of paired cases in this group',
    discordant: 'count of paired cases in this group where exactly one of the two would close',
    trial_right: 'count of classified disagreements in this group where the trial was right',
    normal_right: 'count of classified disagreements in this group where the normal investigation was right',
    waiting: 'disagreements in this group not classified yet, case open or review pending',
    hidden: 'paired cases in this group still open, or closed with a review pending',
  } as const;
  return trialCount({
    metric: `trial_group_${column}`,
    title: `${titles[column]}, ${group}`,
    value,
    summary: summaries[column],
    formula: formulas[column],
    inputs: [
      ['Paired', row.paired],
      ['Differed', row.discordant],
      ['Classified disagreements', classified],
    ],
    caveats: ['The same rules as the whole trial, on this group only; a small group says little on its own.'],
  });
}

/** A count of the cases left out of the comparison (or counted apart from it). */
export function explainTrialApart(title: string, value: number, summary: string, caveat: string): Explanation {
  return trialCount({
    metric: 'trial_apart',
    title,
    value,
    summary,
    formula: 'count of this trial’s sampled cases in this group',
    inputs: [[title, value]],
    caveats: [caveat],
  });
}

/** The trial's spend so far (`cost:view` only). */
export function explainTrialSpend(spend: number): Explanation {
  return trialCount({
    metric: 'trial_spend',
    title: 'Spent on separate investigations',
    value: spend,
    display: money(spend),
    summary: `The ledger cost of every separate investigation of this trial so far: ${money(spend)}.`,
    formula: 'sum of the cost recorded for each separate investigation',
    inputs: [['Spend so far', money(spend), 'Cost ledger, Runbook trial surface']],
    caveats: ['Inside the daily AI budget; separate investigations stop at the budget headroom and at the trials’ own daily cap.'],
  });
}

/** A median the server computed over the paired cases (cost or seconds), for one arm ("normal investigation"). */
export function explainTrialMedian(
  arm: RunbookTrialArm,
  kind: 'cost' | 'seconds',
  armLabel: string,
): Explanation | null {
  const value = kind === 'cost' ? arm.median_cost_usd : arm.median_seconds;
  if (value == null) return null;
  const n = arm.would_close.of;
  const display = kind === 'cost' ? money(value) : secondsText(value);
  const what = kind === 'cost' ? 'cost per case' : 'time to a verdict';
  return {
    metric: `trial_median_${kind}`,
    title: `${kind === 'cost' ? 'Median cost per case' : 'Median time to a verdict'}, ${armLabel}`,
    value,
    display,
    summary: `Median ${what} of the ${armLabel} over ${plural(n, 'paired case')}: ${display}.`,
    formula: 'the middle value of the paired cases, sorted (the mean of the two middle values for an even count)',
    inputs: [{ key: 'n', label: 'Paired cases', value: n.toLocaleString(), source: 'This trial' }],
    steps: [],
    provenance: 'server_computed',
    caveats:
      kind === 'cost'
        ? ['Each case’s cost is what the ledger recorded for that investigation. The trial’s own calls are recorded on the Runbook trial surface.']
        : ['Measured from the start of the investigation to its verdict.'],
  };
}

/** The paired test, named for the two arms of a trial. */
export function explainTrialTest(test: RunbookTrialTest): Explanation | null {
  return explainMcNemar(test.b, test.c, {
    alpha: test.alpha,
    interim: test.interim,
    arms: { first: 'the normal investigation', second: 'the trial' },
  });
}

/**
 * The reading: each rule the server checks, in order, with the numbers it compared, so a
 * reader can see why the trial reads what it reads.
 */
export function explainReading(
  view: RunbookTrialReadingView,
  figures: { b: number; c: number; waiting: number; discordant: number; missed: number; p: number | null },
): Explanation {
  const yes = (v: boolean) => (v ? 'yes' : 'no');
  const pText = figures.p == null ? 'none' : figures.p.toLocaleString('en-US', { maximumFractionDigits: 6 });
  const alpha = view.alpha.toLocaleString('en-US', { maximumFractionDigits: 4 });
  const waitingLimit = Math.floor(TRIAL_MAX_WAITING_SHARE * figures.discordant);
  const classified = figures.b + figures.c;
  // Each rule from the numbers it lists, as the server checks them, in order; a rule after
  // the one that decided the reading was not checked.
  const rule1 = figures.missed > 0;
  const rule2 = figures.b > figures.c && figures.p != null && figures.p < view.alpha;
  const enough =
    view.days_running >= view.min_days &&
    view.paired >= TRIAL_MIN_PAIRS &&
    figures.waiting <= TRIAL_MAX_WAITING_SHARE * figures.discordant &&
    (classified >= TRIAL_MIN_CLASSIFIED_DISAGREEMENTS || view.paired >= view.target_pairs);
  const rule4 = figures.c > figures.b && figures.p != null && figures.p < view.alpha;
  const notChecked = 'not checked: an earlier rule decided';
  const steps: ExplanationStep[] = [
    {
      label: '1. A confirmed threat the trial would close',
      expression: `${figures.missed.toLocaleString()} such cases`,
      result: rule1 ? 'Trial behind' : 'none',
    },
    {
      label: '2. Normal right more often',
      expression: `${figures.b.toLocaleString()} > ${figures.c.toLocaleString()} and p ${pText} < ${alpha}`,
      result: rule1 ? notChecked : rule2 ? 'yes: Trial behind' : 'no',
    },
    {
      label: '3. Enough evidence',
      expression: [
        `days ${view.days_running.toLocaleString()} of ${view.min_days.toLocaleString()}`,
        `paired ${view.paired.toLocaleString()} of ${TRIAL_MIN_PAIRS}`,
        `waiting ${figures.waiting.toLocaleString()} of at most ${waitingLimit.toLocaleString()}`,
        `classified disagreements ${classified.toLocaleString()} of ${TRIAL_MIN_CLASSIFIED_DISAGREEMENTS} (or the target of ${view.target_pairs.toLocaleString()} reached)`,
      ].join('; '),
      result: rule1 || rule2 ? notChecked : enough ? 'yes' : 'not yet: Not enough evidence yet',
    },
    {
      label: '4. Trial right more often',
      expression: `${figures.c.toLocaleString()} > ${figures.b.toLocaleString()} and p ${pText} < ${alpha}`,
      result: rule1 || rule2 || !enough ? notChecked : rule4 ? 'yes: Trial ahead' : yes(false),
    },
  ];
  return {
    metric: 'trial_reading',
    title: 'How the reading is decided',
    value: view.reading,
    display: READING_LABEL[view.reading],
    summary: `${READING_LABEL[view.reading]}: the first rule that holds, checked in order, decides the reading.`,
    formula: 'Trial behind, then Not enough evidence yet, then Trial ahead, else No clear difference',
    inputs: [
      { key: 'paired', label: 'Paired cases', value: view.paired.toLocaleString(), source: 'This trial' },
      { key: 'target', label: 'Target', value: view.target_pairs.toLocaleString(), source: 'Set when the trial started' },
      { key: 'days', label: 'Days running', value: view.days_running.toLocaleString(), source: 'This trial' },
      { key: 'min_days', label: 'Minimum days', value: view.min_days.toLocaleString(), source: 'Set when the trial started' },
      { key: 'b', label: 'Normal investigation right', value: figures.b.toLocaleString(), source: 'Classified disagreements' },
      { key: 'c', label: 'Trial right', value: figures.c.toLocaleString(), source: 'Classified disagreements' },
      { key: 'alpha', label: 'Threshold', value: alpha, source: view.interim ? 'Stricter until the target is reached' : 'From the target on' },
    ],
    steps,
    provenance: 'server_computed',
    caveats: [
      'The thresholds are fixed, not settings, so a reading cannot be tuned into a result.',
      'There is no composite score: the reading is one of four words with the counts behind it.',
    ],
  };
}
