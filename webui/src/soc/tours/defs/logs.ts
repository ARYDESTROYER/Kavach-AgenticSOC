/**
 * Search logs (`logs`, page `logs`, `sources:read`; TOUR SPEC 6.6, resolved in the part 2 anchor
 * audit). The query bar is drawn on the page's first render, so the first step resolves at once
 * (W10). Log rows are records, never events (R20-D4), except inside a quoted label.
 */
import type { TourDef } from '../types';

export const LOGS_TOUR: TourDef = {
  id: 'logs',
  steps: [
    {
      id: 'logs.query',
      anchor: 'logs.query-bar',
      side: 'bottom',
      copy: {
        title: 'One query language',
        body: 'Write field:value conditions joined with AND, OR and NOT. Query syntax lists every operator.',
      },
    },
    {
      id: 'logs.sources',
      anchor: 'logs.sources',
      side: 'bottom',
      copy: {
        title: 'One query, every source',
        body: 'The query runs on every source you can read, unless it names one with @source. Each source shows how many records matched, or why it could not run the query.',
      },
    },
    {
      id: 'logs.chart',
      anchor: 'logs.chart',
      side: 'bottom',
      // Titled by what it does, since the chart's own title names records, alerts or events
      // by the split and the query (R20-D4).
      copy: {
        title: 'Over time',
        body: 'It counts the matching records. Split by Level, Kind (alert, event or undeclared) or Source, or drag across the bars to look at that span.',
      },
    },
    {
      id: 'logs.fields',
      anchor: 'logs.fields',
      phone: null,
      side: 'right',
      optional: true,
      copy: {
        title: 'Fields in the results',
        body: 'Each field and how many matching records have it. Open a field for its top values, then filter for or filter out a value.',
      },
    },
    {
      id: 'logs.event',
      anchor: 'logs.event-row',
      side: 'top',
      optional: true,
      copy: {
        title: 'Open a row',
        body: 'Select a row to see all its fields and the records around it.',
      },
    },
  ],
};
