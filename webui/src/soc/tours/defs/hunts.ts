/**
 * Hunts and the daily review (`hunts`, page `hunts`, view `list`, `hunts:read`; TOUR SPEC 6.9,
 * resolved in the part 2 anchor audit). The tab list waits for the review's schedule and
 * reports, so the first step points at what the page draws on its first render (W10): the
 * page's title row, where the state of the review sits beside the title, or, in Demo mode
 * (which draws no state, UIG2-D10), the page's Demo notice (WAVE2 6, UIG2 R10). Choosing the
 * Leads, Schedule or Metrics tab pauses the tour; selecting a day or a lead in Reports does not.
 */
import type { TourDef } from '../types';

export const HUNTS_TOUR: TourDef = {
  id: 'hunts',
  steps: [
    {
      id: 'hunts.state',
      anchor: 'page.title',
      side: 'bottom',
      when: { demo: false },
      copy: {
        title: 'The daily event review',
        body: 'It reads your event logs on a schedule and looks for leads. It is off until someone with permission turns it on after a passing source test; when it is on, the state beside the title shows its next run, 06:00 by default, in the review\u2019s time zone.',
      },
    },
    {
      id: 'hunts.demo',
      anchor: 'hunt.demo-note',
      side: 'bottom',
      when: { demo: true },
      copy: {
        title: 'Sample reports',
        body: 'In Demo mode the review\u2019s reports are sample data, so you can see what it finds without reading a real source.',
      },
    },
    {
      id: 'hunts.tabs',
      anchor: 'hunt.tabs',
      side: 'bottom',
      copy: {
        title: 'Reports and leads',
        body: 'Reports holds one report per day and Leads every lead across them. Schedule sets when and what the review reads, and Metrics shows how its leads were graded.',
      },
    },
    {
      id: 'hunts.days',
      anchor: 'hunt.days',
      side: 'right',
      optional: true,
      copy: {
        title: 'One report per day',
        body: 'Select a day to read what the review found.',
      },
      variants: {
        // On a phone the days are a list to choose from, above the report.
        phone: {
          title: 'One report per day',
          body: 'Choose a day\u2019s report to read what the review found.',
        },
      },
    },
    {
      id: 'hunts.summary',
      anchor: 'hunt.summary',
      side: 'bottom',
      optional: true,
      copy: {
        title: 'What it found',
        body: 'The leads it found and any problems with the data. Below it, each method shows what it read and the queries it ran.',
      },
    },
    {
      id: 'hunts.leads',
      anchor: 'hunt.lead-actions',
      side: 'top',
      optional: true,
      copy: {
        title: 'Work a lead',
        body: 'Grade a lead Useful, Benign or Not enough information. Your role decides which other actions you see: Promote opens a case held for a person, Investigate starts an AI investigation, and Mark benign hides the lead from later reports for the days you choose.',
      },
      variants: {
        demo: {
          title: 'Work a lead',
          body: 'Grade a lead, promote it to a case, start an AI investigation or mark it benign from here. In Demo mode these actions are turned off.',
        },
      },
    },
  ],
};
