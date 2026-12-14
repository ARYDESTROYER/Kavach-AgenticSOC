/**
 * Operator days west of UTC (Round 19 TRIAL review, TRIAL-R1 and TRIAL-X1).
 *
 * A trial day, a projected day and the last day of sampling are calendar dates
 * (`YYYY-MM-DD`): they name a day, not an instant. Read as UTC midnight and printed in the
 * viewer's zone they showed one day early for a viewer west of UTC. This file runs in a
 * child process pinned to Los Angeles (`*.tz.test.*`, vitest.config.ts), so the first case
 * proves the pin took; every other case fails if a day is moved into the viewer's zone.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';

import type { RunbookTrialRecordView, RunbookTrialView } from '@/lib/types-runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import { formatCalendarDay } from '../../shared/dates';
import { CaseInspector } from '../CaseInspector';
import { explainProjection } from '../explain-telemetry';
import { TrialProgressCard } from '../TrialProgress';
import { dayFilterChoices, filterChipLabel } from '../TrialRecords';
import { dayLabel } from '../TrialOverTime';
import { recordDayText } from '../text';
import { sample } from './samples';

const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/Los_Angeles';
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const PAGE = sample<{ records: RunbookTrialRecordView[] }>('trial-records-scanner-triage-tuned.json');
const VIEW = sample<RunbookTrialView>('trial-scanner-triage-tuned.json');
const RECORD: RunbookTrialRecordView = { ...PAGE.records[0], day: '2026-12-12', sampled_at: '2026-12-12T03:00:00Z' };

describe('the zone pin', () => {
  it('takes effect in this process (otherwise every case below proves nothing)', () => {
    expect(new Date(Date.UTC(2026, 11, 12, 12)).getTimezoneOffset()).toBe(480);
  });
});

describe('operator days in Los Angeles', () => {
  it('prints a bare day as the date it names', () => {
    expect(formatCalendarDay('2026-12-12')).toBe('12 Dec 2026');
    expect(formatCalendarDay('2026-01-01')).toBe('1 Jan 2026');
    expect(dayLabel('2024-01-02')).toBe('2 Jan 2024');
    expect(formatCalendarDay('')).toBe('');
    expect(formatCalendarDay('not a day')).toBe('not a day');
  });

  it('shows the Cases Day column, the Day filter options and its chip on the record day', () => {
    expect(recordDayText(RECORD)).toBe('12 Dec 2026');
    expect(dayFilterChoices([{ day: '2026-12-11' }, { day: '2026-12-12' }])).toEqual([
      { value: '2026-12-12', label: '12 Dec 2026' },
      { value: '2026-12-11', label: '11 Dec 2026' },
    ]);
    expect(filterChipLabel('day', '2026-12-12', new Map())).toBe('Day: 12 Dec 2026');
  });

  it("shows the inspector's Day on the record day", async () => {
    render(
      <TooltipProvider>
        <CaseInspector record={RECORD} onOpenChange={() => undefined} costWithheld={false} />
      </TooltipProvider>,
    );
    const sheet = await screen.findByRole('dialog');
    const facts = within(sheet).getByRole('region', { name: 'The case' });
    const day = within(facts).getByText('Day').parentElement as HTMLElement;
    expect(day.textContent).toContain('12 Dec 2026');
    expect(day.textContent).not.toContain('11 Dec 2026');
  });

  it('projects the target and the last day of sampling on the days the server named', () => {
    const progress = VIEW.progress!;
    expect(progress.projected_target_day).toBe('2027-01-23');
    render(
      <TooltipProvider>
        <TrialProgressCard progress={progress} reading={null} endedAt={null} test={{ b: 0, c: 1 }} />
      </TooltipProvider>,
    );
    const line = document.querySelector('[data-trial-projection]') as HTMLElement;
    expect(line.textContent).toContain('the target is reached about 23 Jan 2027');
    const e = explainProjection(progress, line.textContent ?? '');
    expect(e.display).toBe('23 Jan 2027');
    expect(e.inputs.find((i) => i.label === 'Last day of sampling')?.value).toBe('23 Feb 2027');
  });
});
