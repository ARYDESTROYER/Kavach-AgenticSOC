/**
 * TimelineModule: the Summary's short Timeline (Round 17, critique 12). The first event and
 * the case opening lead, then the history in append order, oldest first; at most five rows
 * with "{k} more in Activity" in each gap where rows were folded; the newest person row
 * always shows, with the replaced-close
 * sentence; each row carries an icon tag for who produced it; a case over several UTC days
 * dates each day's first row; "How this case was built" opens the build story sheet.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render as testingRender, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { TooltipProvider } from '@/ui/tooltip';

import type { Case } from '@/lib/types';

import { CLOSE_REPLACED_TEXT } from '../model';
import { TimelineModule, hasTimeline } from '../TimelineModule';

function render(ui: ReactElement) {
  return testingRender(<TooltipProvider>{ui}</TooltipProvider>);
}

const BASE = {
  case_id: 'c1',
  status: 'needs_human',
  first_seen_millis: Date.parse('2026-11-03T08:05:00Z'),
  created_at: '2026-11-03T08:08:00Z',
};

const rows = () => Array.from(screen.getByTestId('summary-timeline-rows').querySelectorAll('[data-timeline-row]'));

describe('TimelineModule', () => {
  it('leads with the first event and the case opening, oldest first, each with its icon tag', () => {
    render(
      <TimelineModule
        c={{
          ...BASE,
          history: [
            { event: 'attach', added_events: 2, ts: '2026-11-03T08:08:30Z' },
            { event: 'decision', status: 'escalated', decision_by: 'agent', ts: '2026-11-03T08:09:00Z' },
            { event: 'analyst_action', action: 'acknowledge', analyst: 'lee', ts: '2026-11-03T08:20:00Z' },
          ],
        } as unknown as Case}
      />,
    );
    const list = screen.getByRole('list', { name: 'Case timeline, oldest first, times in UTC' });
    expect(list.tagName).toBe('OL');
    expect(rows().map((r) => r.getAttribute('data-kind'))).toEqual(['source', 'code', 'source', 'code', 'analyst']);
    expect(rows()[0]).toHaveTextContent(/^08:05.*First event$/);
    expect(rows()[1]).toHaveTextContent(/^08:08.*Case opened$/);
    expect(rows()[4]).toHaveTextContent(/by lee$/);
    // Each row's tag is the provenance icon (a person, the code, the source).
    for (const row of rows()) expect(row.querySelector(`[data-provenance="${row.getAttribute('data-kind') === 'analyst' ? 'analyst' : row.getAttribute('data-kind')}"]`)).not.toBeNull();
    // Times are recorded times in a <time> element, in UTC: a quiet foot note says so,
    // never a caption that reads as part of the title (Round 17 review).
    expect(rows()[0].querySelector('time')).toHaveAttribute('datetime', '2026-11-03T08:05:00.000Z');
    expect(screen.getByTestId('summary-timeline-zone')).toHaveTextContent(/^Times in UTC$/);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/^Timeline$/);
    expect(screen.getByTestId('summary-timeline').querySelector('[data-panel-caption]')?.textContent ?? '').not.toMatch(/UTC/);
  });

  it('folds the middle of a long history into "{k} more in Activity", which opens Activity', () => {
    const onOpenActivity = vi.fn();
    const history = Array.from({ length: 5 }, (_, i) => ({
      event: 'decision',
      status: 'needs_human',
      decision_by: 'system',
      ts: `2026-11-03T08:${String(10 + i).padStart(2, '0')}:00Z`,
    }));
    render(<TimelineModule c={{ ...BASE, history } as unknown as Case} onOpenActivity={onOpenActivity} />);
    expect(rows()).toHaveLength(4);
    const more = screen.getByTestId('summary-timeline-more');
    // Between the first two rows and the newest two.
    const items = Array.from(screen.getByTestId('summary-timeline-rows').children);
    expect(items.indexOf(more)).toBe(2);
    expect(more).toHaveTextContent('3 more in Activity');
    fireEvent.click(within(more).getByRole('button'));
    fireEvent.click(screen.getByTestId('summary-link-activity'));
    expect(onOpenActivity).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('summary-link-activity')).toHaveAttribute('aria-keyshortcuts', 'Alt+5');
  });

  it('keeps the newest person row and says the AI investigation replaced the close', () => {
    render(
      <TimelineModule
        c={{
          ...BASE,
          history: [
            { event: 'analyst_action', action: 'close', analyst: 'Admin', ts: '2026-11-03T08:10:00Z', classified_disposition: 'benign' },
            { event: 'attach', added_events: 1, ts: '2026-11-03T08:11:00Z' },
            { event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-11-03T08:12:00Z' },
            { event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-11-03T08:13:00Z' },
          ],
        } as unknown as Case}
      />,
    );
    const person = rows().find((r) => r.getAttribute('data-kind') === 'analyst');
    expect(person).toHaveTextContent(/by Admin/);
    expect(within(person as HTMLElement).getByTestId('summary-timeline-note')).toHaveTextContent(CLOSE_REPLACED_TEXT);
    // The folded rows (08:11, 08:12) come after the 08:10 close, so the marker does too.
    const items = Array.from(screen.getByTestId('summary-timeline-rows').children).map((li) =>
      li.getAttribute('data-testid') === 'summary-timeline-more' ? 'more' : (li.querySelector('time')?.textContent ?? ''),
    );
    expect(items).toEqual(['08:05', '08:08', '08:10', 'more', '08:13']);
  });

  it('puts one marker in each gap, so the list stays in time order', () => {
    const row = (min: number) => ({ event: 'decision', status: 'needs_human', decision_by: 'system', ts: `2026-11-03T08:${min}:00Z` });
    render(
      <TimelineModule
        c={{
          ...BASE,
          history: [row(10), row(11), { event: 'analyst_action', action: 'acknowledge', analyst: 'lee', ts: '2026-11-03T08:12:00Z' }, row(13), row(14), row(15)],
        } as unknown as Case}
      />,
    );
    const items = Array.from(screen.getByTestId('summary-timeline-rows').children).map((li) =>
      li.getAttribute('data-testid') === 'summary-timeline-more' ? li.textContent : (li.querySelector('time')?.textContent ?? ''),
    );
    expect(items).toEqual(['08:05', '08:08', '2 more in Activity', '08:12', '2 more in Activity', '08:15']);
  });

  it("dates each day's first row on a case over several UTC days", () => {
    render(
      <TimelineModule
        c={{
          case_id: 'c1',
          first_seen_millis: Date.parse('2026-11-03T23:58:00Z'),
          created_at: '2026-11-04T00:02:00Z',
          history: [{ event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-11-04T00:03:00Z' }],
        } as unknown as Case}
      />,
    );
    const [first, second, third] = rows();
    expect(first).toHaveTextContent(/^2026-11-0323:58/);
    expect(second).toHaveTextContent(/^2026-11-0400:02/);
    // The same day again: the date is for a screen reader only.
    expect(third.querySelector('time .sr-only')).toHaveTextContent('2026-11-04');
  });

  it('opens the build story beside the case, handing over the opener', () => {
    const onOpenBuildStory = vi.fn();
    render(<TimelineModule c={BASE as unknown as Case} onOpenBuildStory={onOpenBuildStory} />);
    const link = screen.getByTestId('summary-build-story');
    expect(link).toHaveTextContent('How this case was built');
    expect(link).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(link);
    expect(onOpenBuildStory).toHaveBeenCalledWith(link);
  });

  it('renders only when the case has something to tell', () => {
    expect(hasTimeline({ case_id: 'c' } as Case)).toBe(false);
    expect(hasTimeline(BASE as unknown as Case)).toBe(true);
  });
});
