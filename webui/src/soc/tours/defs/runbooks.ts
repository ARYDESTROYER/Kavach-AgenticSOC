/**
 * Work with runbooks (`runbooks`, page `runbooks`, view `list`, `runbooks:read`; TOUR SPEC 6.8,
 * resolved in the part 2 anchor audit). The figures strip is drawn on the page's first render,
 * so the first step resolves at once (W10). `runbooks.runs` quotes the RBS-D24 guidance sentence
 * verbatim (`runbooks/selection/method-words.ts`): a runbook never closes or escalates a case (#3).
 */
import type { TourDef } from '../types';

export const RUNBOOKS_TOUR: TourDef = {
  id: 'runbooks',
  steps: [
    {
      id: 'runbooks.figures',
      anchor: 'rb.figures',
      side: 'bottom',
      copy: {
        title: 'Runbooks at work',
        body: 'Published runbooks, how many runs started and completed, how many cases have a runbook and what needs attention.',
      },
    },
    {
      id: 'runbooks.trials',
      anchor: 'rb.trials',
      side: 'bottom',
      optional: true,
      copy: {
        title: 'Try before you publish',
        body: 'A version in trial guides a separate investigation beside the normal one on sampled cases, so you can compare the two before you publish it.',
      },
      variants: {
        grant: {
          anyOf: [
            ['runbooks', 'manage'],
            ['runbooks', 'publish'],
          ],
          copy: {
            title: 'Try before you publish',
            body: 'A version in trial guides a separate investigation beside the normal one on sampled cases, so you can compare the two before you publish it. A runbook with no published version is listed in Start runbook under In trial (not published yet) until it is published.',
          },
        },
      },
    },
    {
      id: 'runbooks.library',
      anchor: 'rb.library',
      side: 'top',
      copy: {
        title: 'The library',
        body: 'Every runbook and its state: Draft, In review, In trial, Published or Retired. Open one to read its steps and when it applies.',
      },
      variants: {
        grant: {
          anyOf: [['settings', 'manage']],
          copy: {
            title: 'The library',
            body: 'Every runbook and its state: Draft, In review, In trial, Published or Retired. Open one to read its steps and when it applies. How a runbook is chosen, in Settings under Integrations, Runbooks, sets how a case gets its runbook.',
          },
        },
      },
    },
    {
      id: 'runbooks.gaps',
      anchor: 'rb.gaps',
      side: 'top',
      copy: {
        title: 'Rules with no runbook',
        body: 'Rules that raised cases recently but match no published runbook. Each one is a gap worth covering.',
      },
    },
    {
      id: 'runbooks.runs',
      anchor: 'rb.runs',
      side: 'top',
      copy: {
        title: 'Runs on cases',
        body: 'On a case, Response shows the runbook, its steps and Why this runbook, which says how it was chosen. A runbook that guides the agent can change what it concludes. A runbook never closes or escalates a case: code decides that against your auto-close policy.',
      },
    },
  ],
};
