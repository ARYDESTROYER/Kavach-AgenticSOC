/**
 * Triage a case (`case-manager`, page `case_manager`, `cases:read`; TOUR SPEC 6.4, resolved in
 * the part 2 anchor audit). The queue band is drawn on the page's first render, so the first
 * step resolves at once (W10). Next on the queue step opens the first row's case when none is
 * open (TOUR-D8); the steps about a case are dropped when no case could be opened.
 */
import type { TourDef } from '../types';

export const CASE_MANAGER_TOUR: TourDef = {
  id: 'case-manager',
  steps: [
    {
      id: 'case-manager.scopes',
      anchor: 'cm.scopes',
      side: 'bottom',
      copy: {
        title: 'Your queue',
        body: 'Active holds open cases that need work and All holds every case. Mine, Review and Event activity appear when they apply: your cases, automatic closes picked for a second look, and event clusters waiting for a signal.',
      },
    },
    {
      id: 'case-manager.open',
      anchor: 'cm.queue-row',
      fallbacks: ['cm.queue-empty'],
      side: 'right',
      opensCase: true,
      copy: {
        title: 'Open a case',
        body: 'Each row shows a case\u2019s severity, risk, status and number. Select one to open it beside the queue.',
      },
      variants: {
        phone: {
          title: 'Open a case',
          body: 'Each row shows a case\u2019s severity, risk, status and number. Select one to open it.',
        },
        fallback: {
          title: 'Cases appear here',
          body: 'When cases arrive, each one is a row here. Select one to open it beside the queue.',
        },
      },
    },
    {
      id: 'case-manager.meta',
      anchor: 'cm.meta',
      // A phone's case header leaves out the verdict and the risk: the Summary's band has them.
      phone: 'cm.verdict',
      side: 'bottom',
      needsCase: true,
      copy: {
        title: 'What the agent found',
        body: 'The verdict and its confidence come from the AI investigation. The risk score is worked out by code from the case\u2019s inputs. Select a figure to see how it was calculated.',
      },
    },
    {
      id: 'case-manager.tabs',
      anchor: 'cm.tabs',
      side: 'bottom',
      needsCase: true,
      copy: {
        title: 'Views of one case',
        body: 'Summary comes first, then Evidence, the AI investigation, Response, Activity and Chat; Alt+1 to Alt+6 move between them. On Response, Why this runbook says how the case\u2019s runbook was chosen.',
      },
      variants: {
        phone: {
          title: 'Views of one case',
          body: 'Summary comes first, then Evidence, the AI investigation, Response, Activity and Chat. On Response, Why this runbook says how the case\u2019s runbook was chosen.',
        },
      },
    },
    {
      id: 'case-manager.act',
      anchor: 'cm.take-action',
      side: 'bottom',
      needsCase: true,
      copy: {
        title: 'Act on the case',
        body: 'Acknowledge, assign, escalate or close from here. Whether a case closes on its own is decided by code against your auto-close policy, never by the AI\u2019s wording.',
      },
      variants: {
        noGrant: {
          anyOf: [['cases', 'write']],
          copy: {
            title: 'Acting on a case',
            body: 'Your role can read cases but not change them. People who work cases acknowledge, assign, escalate and close them from here.',
          },
        },
      },
    },
    {
      id: 'case-manager.facts',
      anchor: 'cm.facts',
      side: 'left',
      needsCase: true,
      copy: {
        title: 'Facts and questions',
        body: 'Case facts opens the inspector beside the case; press ] to show or hide it. The Chat tab, Alt+6, asks the assistant about this case. The assistant only reads: it never changes the case.',
      },
      variants: {
        phone: {
          title: 'Facts and questions',
          body: 'Case facts shows the case\u2019s details. The Chat tab asks the assistant about this case; it only reads and never changes the case.',
        },
      },
    },
  ],
};
