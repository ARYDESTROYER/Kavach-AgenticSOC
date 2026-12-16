/**
 * Settings, Advanced, Investigator log access: the explanations behind the comparison's
 * figures (Round 20 LOGS SPEC 6.4; the house rule "every new figure has an Explain").
 *
 * The comparison is a runbook trial with the subject `investigator_mode`, so its figures are
 * the trial view's and so are their explanations: these builders call the runbook trial's
 * (`@/soc/runbooks/trial/explain`) and say them in the comparison's words ("Reading all
 * sources" for the trial arm, "Original access" for the normal one). Pure: the Explain kit
 * renders them and computes nothing. Every value is plain text (#9).
 */
import type { Explanation } from '@/lib/explain/types';
import type { RunbookTrialArm, RunbookTrialDisagreements, RunbookTrialPeople, RunbookTrialShare, RunbookTrialView } from '@/lib/types-runbooks';
import {
  explainReading,
  explainTrialDisagreement,
  explainTrialMissed,
  explainTrialShare,
} from '@/soc/runbooks/trial/explain';

/** The comparison's arm names, in a sentence and as a column. */
export const ALL_SOURCES_ARM = 'reading all sources';
export const ORIGINAL_ARM = 'original access';

/**
 * The runbook trial's words and the comparison's, in the order they are replaced (longer
 * phrases first, so "Trial behind" is never read as "Trial" then "behind").
 */
const WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Trial behind/g, 'Reading all sources behind'],
  [/Trial ahead/g, 'Reading all sources ahead'],
  [/A confirmed threat the trial would close/g, 'A confirmed threat reading all sources would close'],
  [/Normal investigation right/g, 'Original access right'],
  [/Normal right more often/g, 'Original access right more often'],
  [/Trial right more often/g, 'Reading all sources right more often'],
  [/Trial right/g, 'Reading all sources right'],
  [/Normal right/g, 'Original access right'],
  [/normal investigation/g, ORIGINAL_ARM],
  [/\bnormal right\b/g, 'original access right'],
  [/\btrial right\b/g, 'reading all sources right'],
  [/the trial alone would close/g, 'reading all sources alone would close'],
  [/the trial would close/g, 'reading all sources would close'],
  [/the trial would not have/g, 'reading all sources would not have'],
  [/the trial’s sampled cases/g, 'the comparison’s sampled cases'],
  [/This trial/g, 'This comparison'],
  [/Set when the trial started/g, 'Set when the comparison started'],
  [/the trial\b/g, ALL_SOURCES_ARM],
];

/** One text in the comparison's words. */
export function comparisonText(text: string): string {
  return WORDS.reduce((out, [from, to]) => out.replace(from, to), text);
}

/** A runbook trial explanation said in the comparison's words. */
export function inComparisonWords(explanation: Explanation): Explanation;
export function inComparisonWords(explanation: Explanation | null): Explanation | null;
export function inComparisonWords(explanation: Explanation | null): Explanation | null {
  if (!explanation) return null;
  return {
    ...explanation,
    title: explanation.title ? comparisonText(explanation.title) : explanation.title,
    display: comparisonText(explanation.display),
    summary: comparisonText(explanation.summary),
    formula: comparisonText(explanation.formula),
    inputs: explanation.inputs.map((input) => ({
      ...input,
      label: comparisonText(input.label),
      source: comparisonText(input.source),
    })),
    steps: explanation.steps.map((step) => ({
      label: comparisonText(step.label),
      expression: comparisonText(step.expression),
      result: comparisonText(step.result),
    })),
    caveats: explanation.caveats.map(comparisonText),
    provenanceNote: explanation.provenanceNote ? comparisonText(explanation.provenanceNote) : explanation.provenanceNote,
  };
}

/** How the reading word was decided: the trial's four rules, in the comparison's words. */
export function explainComparisonReading(view: RunbookTrialView): Explanation | null {
  const reading = view.reading;
  if (!reading) return null;
  const d = view.disagreements;
  return inComparisonWords(
    explainReading(reading, {
      b: view.test?.b ?? d?.normal_right ?? 0,
      c: view.test?.c ?? d?.trial_right ?? 0,
      waiting: d?.waiting ?? 0,
      discordant: d?.discordant ?? 0,
      missed: d?.trial_only_missed?.length ?? 0,
      p: view.test?.p_exact ?? null,
    }),
  );
}

/** The paired cases: new cases both investigations ran on. */
export function explainComparisonPaired(d: RunbookTrialDisagreements): Explanation {
  return {
    metric: 'investigator_logs_comparison_paired',
    title: 'Paired cases',
    value: d.paired,
    display: d.paired.toLocaleString('en-US'),
    summary: `${d.paired.toLocaleString('en-US')} sampled new cases had both investigations: the original access live, and reading all sources as a separate investigation beside it.`,
    formula: 'count of sampled cases with both investigations recorded',
    inputs: [{ key: 'paired', label: 'Paired cases', value: d.paired.toLocaleString('en-US'), source: 'This comparison' }],
    steps: [],
    provenance: 'server_computed',
    caveats: [
      'A case is sampled only when its live investigation used the original access and no runbook trial sampled it first.',
      'A case still open, or under review, is counted here but its answers stay hidden until it is classified.',
    ],
  };
}

/** Where the two would act differently, in the comparison's words. */
export function explainComparisonDiscordant(d: RunbookTrialDisagreements): Explanation {
  return inComparisonWords(explainTrialDisagreement('discordant', d));
}

/** The classified disagreements: how many people classified, and who was right. */
export function explainComparisonClassified(d: RunbookTrialDisagreements): Explanation {
  const classified = d.classified;
  return {
    metric: 'investigator_logs_comparison_classified',
    title: 'Classified disagreements',
    value: classified,
    display: classified.toLocaleString('en-US'),
    summary: `${classified.toLocaleString('en-US')} of the ${d.discordant.toLocaleString('en-US')} disagreements are classified by your analysts: reading all sources was right on ${d.trial_right.toLocaleString('en-US')}, the original access on ${d.normal_right.toLocaleString('en-US')}.`,
    formula: 'reading all sources right + original access right',
    inputs: [
      { key: 'discordant', label: 'Would act differently', value: d.discordant.toLocaleString('en-US'), source: 'This comparison' },
      { key: 'c', label: 'Reading all sources right', value: d.trial_right.toLocaleString('en-US'), source: 'Classified by people' },
      { key: 'b', label: 'Original access right', value: d.normal_right.toLocaleString('en-US'), source: 'Classified by people' },
    ],
    steps: [
      {
        label: 'Classified',
        expression: `${d.trial_right.toLocaleString('en-US')} + ${d.normal_right.toLocaleString('en-US')}`,
        result: classified.toLocaleString('en-US'),
      },
    ],
    provenance: 'server_computed',
    caveats: ['In a disagreement exactly one of the two is right once people classify the case.'],
  };
}

/** A share cell of one arm ("Right calls", "Agreed with people"). */
export function explainComparisonShare(
  share: RunbookTrialShare,
  measure: 'Right calls' | 'Agreed with people',
  isAllSources: boolean,
): Explanation {
  const counted = measure === 'Right calls' ? 'Right calls' : 'Same verdict as people';
  return inComparisonWords(
    explainTrialShare(
      share,
      { measure, arm: isAllSources ? ALL_SOURCES_ARM : ORIGINAL_ARM, counted, of: 'Classified cases' },
      `investigator_logs_comparison_${measure === 'Right calls' ? 'right_calls' : 'agreed'}_${isAllSources ? 'v2' : 'v1'}`,
    ),
  );
}

/** Missed threats of one arm. */
export function explainComparisonMissed(arm: RunbookTrialArm, isAllSources: boolean): Explanation {
  return inComparisonWords(explainTrialMissed(arm, isAllSources ? ALL_SOURCES_ARM : ORIGINAL_ARM, isAllSources));
}

/** The People line: how many of the paired cases your analysts classified. */
export function explainComparisonPeople(people: RunbookTrialPeople): Explanation {
  return {
    metric: 'investigator_logs_comparison_people',
    title: 'Classified by your analysts',
    value: people.classified,
    display: `${people.classified.toLocaleString('en-US')} of ${people.cases.toLocaleString('en-US')}`,
    summary: `${people.classified.toLocaleString('en-US')} of the ${people.cases.toLocaleString('en-US')} cases are classified by your analysts: ${people.false_positive.toLocaleString('en-US')} as false positives, ${people.threat.toLocaleString('en-US')} as threats.`,
    formula: 'false positives + threats, of the sampled cases',
    inputs: [
      { key: 'cases', label: 'Sampled cases', value: people.cases.toLocaleString('en-US'), source: 'This comparison' },
      { key: 'fp', label: 'False positives', value: people.false_positive.toLocaleString('en-US'), source: 'Classified by people' },
      { key: 'threat', label: 'Threats', value: people.threat.toLocaleString('en-US'), source: 'Classified by people' },
    ],
    steps: [
      {
        label: 'Classified',
        expression: `${people.false_positive.toLocaleString('en-US')} + ${people.threat.toLocaleString('en-US')}`,
        result: people.classified.toLocaleString('en-US'),
      },
    ],
    provenance: 'server_computed',
    caveats: [
      'Comparison, not cause: people classified the cases the live investigation sent them, so their figures are compared with each investigation, never caused by it.',
    ],
  };
}
