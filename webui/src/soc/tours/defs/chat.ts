/**
 * Ask the assistant (`chat`, page `chat`, no grant; TOUR SPEC 6.5, resolved in the part 2 anchor
 * audit). The first step points at the conversation's title band (SIGNOFF I5): while the chat
 * layout is pending (the conversation list still loading, at most 1,000 ms) the dock with the
 * composer is laid out but hidden, and it moves when the start layout is chosen, while the title
 * band is drawn, visible and in its final place from the page's first render, so the first step
 * resolves at once (W10). Its copy speaks of the conversation the band titles, and the next step,
 * Ask in plain language, points at the composer once the layout has settled (integration
 * verifier V-CON-1: each ring shows what its copy describes). The tour navigates to Chat without
 * options, so an open conversation stays open and the start screen steps are skipped; it never
 * starts a conversation (#5).
 */
import type { TourDef } from '../types';

export const CHAT_TOUR: TourDef = {
  id: 'chat',
  steps: [
    {
      id: 'chat.conversation',
      anchor: 'chat.title',
      side: 'bottom',
      copy: {
        title: 'This conversation',
        body: 'A conversation keeps your questions and the assistant\u2019s answers together. The assistant only reads: it never changes a case or a setting.',
      },
    },
    {
      id: 'chat.ask',
      anchor: 'chat.composer',
      side: 'top',
      copy: {
        title: 'Ask in plain language',
        body: 'Ask about cases, logs, metrics or the Console itself. Answers can be wrong, so check the evidence it cites.',
      },
    },
    {
      id: 'chat.scope',
      anchor: 'chat.scope',
      side: 'top',
      copy: {
        title: 'Choose what it reads',
        body: 'Pick the sources and the time range a question may read. With Auto, each lookup uses its own default window.',
      },
    },
    {
      id: 'chat.starters',
      anchor: 'chat.starters',
      // The list is taller than the room a phone's sheet leaves: the first card stands for it.
      phone: 'chat.starter',
      side: 'top',
      optional: true,
      copy: {
        title: 'Suggestions from your work',
        body: 'These are worked out from your cases and the Console\u2019s own figures, and change with them. Nothing is spent until you ask one.',
      },
      variants: {
        phone: {
          title: 'Suggestions from your work',
          body: 'Suggestions like this one are worked out from your cases and the Console\u2019s own figures, and change with them. Nothing is spent until you ask one.',
        },
      },
    },
    {
      id: 'chat.categories',
      anchor: 'chat.categories',
      side: 'top',
      optional: true,
      copy: {
        title: 'Ready-made questions',
        body: 'Prompts for investigating, hunting, posture and reports. Learn the app answers questions about the Console from its guides.',
      },
    },
    {
      id: 'chat.history',
      anchor: 'chat.history',
      side: 'right',
      copy: {
        title: 'Your conversations',
        body: 'Newest first, and visible only to you. A chat about a case stays with that case instead.',
      },
    },
  ],
};
