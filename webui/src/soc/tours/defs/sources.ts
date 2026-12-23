/**
 * Connect and test a source (`sources`, page `sources`, view `list`, `sources:read`; TOUR SPEC
 * 6.7, resolved in the part 2 anchor audit). The coverage figures are drawn on the page's first
 * render; on a deployment with no source yet the first-run panel stands in (W10), and the steps
 * about the list are dropped with it (`needsAnchorOf`), so the tour goes straight to Add source.
 * The tour never opens Add source or Browse connectors (TOUR-D8): it names them.
 */
import type { TourDef } from '../types';

export const SOURCES_TOUR: TourDef = {
  id: 'sources',
  steps: [
    {
      id: 'sources.figures',
      anchor: 'src.figures',
      fallbacks: ['src.first-run'],
      side: 'bottom',
      copy: {
        title: 'Coverage at a glance',
        body: 'How many sources are enabled, how many events arrived in the last 24 hours, the cases they opened and which sources need attention.',
      },
      variants: {
        fallback: {
          title: 'Connect your first source',
          body: 'Nothing is connected yet. Once a source is, this page shows its coverage, its status and its last test.',
        },
      },
    },
    {
      id: 'sources.list',
      anchor: 'src.list',
      side: 'bottom',
      optional: true,
      needsAnchorOf: 'sources.figures',
      copy: {
        title: 'Your sources',
        body: 'Each source with its status, its recent volume and when it was last tested.',
      },
    },
    {
      id: 'sources.page',
      anchor: 'src.source-link',
      side: 'right',
      optional: true,
      needsAnchorOf: 'sources.figures',
      copy: {
        title: 'A page for each source',
        body: 'Open a source for its overview, events, test, configuration and history, and for a pull source its feeds and fields.',
      },
    },
    {
      id: 'sources.test',
      anchor: 'src.last-test',
      phone: null,
      side: 'left',
      optional: true,
      needsAnchorOf: 'sources.figures',
      copy: {
        title: 'Last test',
        body: 'When each source was last tested. The Test tab on a source\u2019s page checks that a pull source can be reached and read, or that a receiver is getting records, and shows a sample of what it sees.',
      },
    },
    {
      id: 'sources.connectors',
      anchor: 'src.add',
      fallbacks: ['src.browse', 'src.demo-note'],
      side: 'bottom',
      optional: true,
      copy: {
        title: 'Add a source',
        body: 'Add source walks you through choosing a connector or a vendor preset, connecting it and mapping its fields. A pull source is tested before it is saved; a receiver checks delivery after. Under a key field that has a guide, Where do I find this? shows how to get the key.',
      },
      variants: {
        demo: {
          title: 'Connectors in Demo mode',
          body: 'These sources are managed for you. Browse connectors lists every connector and vendor preset with its setup steps and where to find its keys.',
        },
        noGrant: {
          anyOf: [['sources', 'manage']],
          copy: {
            title: 'Connectors',
            body: 'Browse connectors lists every connector and vendor preset with its setup steps. Ask a SOC administrator to connect one.',
          },
        },
        fallback: {
          title: 'Sources managed for you',
          body: 'These sources are managed for you. Browse connectors lists every connector and vendor preset with its setup steps.',
        },
      },
    },
  ],
};
