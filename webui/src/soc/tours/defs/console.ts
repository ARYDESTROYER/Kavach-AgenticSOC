/**
 * Get to know the Console (`console`, any page, no grant; TOUR SPEC 6.3, resolved in the part 2
 * anchor audit). The first step is centred, so it shows at once (W10).
 */
import type { TourDef } from '../types';

export const CONSOLE_TOUR: TourDef = {
  id: 'console',
  steps: [
    {
      id: 'console.welcome',
      anchor: null,
      copy: {
        title: 'Welcome to Agentic SOC',
        body: 'The AI agent investigates cases and recommends a verdict. Code decides which cases close on their own, against your organisation\u2019s auto-close policy, and you review the rest. This tour shows where each of those happens.',
      },
    },
    {
      id: 'console.nav',
      anchor: 'shell.nav',
      side: 'right',
      copy: {
        title: 'Everything is in the navigation',
        body: 'Pages are grouped by job: Overview, Triage, Intelligence, Analytics, Communication and Platform. Ctrl+B (Cmd+B on a Mac) folds the navigation to icons.',
      },
      variants: {
        phone: {
          title: 'Everything is in the menu',
          body: 'Open the menu for every page, grouped by job. The Help Center is at the bottom of it, with every guided tour.',
        },
      },
    },
    {
      id: 'console.case-manager',
      anchor: 'shell.case-manager',
      fallbacks: ['shell.nav'],
      phone: null,
      side: 'right',
      when: { grant: ['cases', 'read'] },
      copy: {
        title: 'Your queue is in Case Manager',
        body: 'Open a case there to see what the agent found, the evidence and what to do next. The Triage a case tour walks through it.',
      },
    },
    {
      id: 'console.search',
      anchor: 'shell.search',
      side: 'bottom',
      copy: {
        title: 'Jump anywhere',
        body: 'Search, or press Ctrl+K (Cmd+K on a Mac), to open any page, setting, case or source. Type \u201ctour\u201d to find every guided tour.',
      },
      variants: {
        phone: {
          title: 'Jump anywhere',
          body: 'Search opens any page, setting, case or source. Search for \u201ctour\u201d to find every guided tour.',
        },
      },
    },
    {
      id: 'console.demo',
      anchor: 'shell.demo',
      side: 'bottom',
      when: { demo: true },
      copy: {
        title: 'You are in Demo mode',
        body: 'Everything here is sample data. Your real cases are hidden and untouched, and nothing here costs money. This chip explains Demo mode and how it ends.',
      },
    },
    {
      id: 'console.help',
      anchor: 'shell.help',
      phone: null,
      side: 'right',
      copy: {
        title: 'Help is always here',
        body: 'The Help Center has the guides for this version and every guided tour. You can also ask Chat how something in the Console works.',
      },
    },
  ],
};
