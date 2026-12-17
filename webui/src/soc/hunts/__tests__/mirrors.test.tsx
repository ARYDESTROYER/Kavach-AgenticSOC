/**
 * The Console mirrors of the daily event review (HUNT SPEC 6.1): the Hunts page in the
 * Workspace with its grant and lazy route, the address keys, the Jobs label and destination,
 * the Inbox category off until a person turns it on, the Roles resource, the Settings link
 * group and anchor, and an audit record's hunt target.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/soc/pages/Inbox.api', async (importActual) => {
  const actual = await importActual<typeof import('@/soc/pages/Inbox.api')>();
  return {
    ...actual,
    inboxApi: {
      ...actual.inboxApi,
      getPrefs: vi.fn().mockResolvedValue({ categories: { assignment: { enabled: false } }, quiet_hours: null, digest: 'off' }),
      putPrefs: vi.fn(),
    },
  };
});

import type { BackgroundJob } from '@/lib/types';
import { FEATURES, ROUTES } from '@/soc/registry';
import { optsFromHash, pageFromHash, pageHash } from '@/soc/router';
import { destinationActionLabel, jobDestination, jobDestinationFromUrl, jobSummary } from '@/soc/jobs/jobs';
import { jobKindLabel } from '@/soc/jobs/job-kind';
import { CATEGORY_META, DEFAULT_OFF_CATEGORIES, NOTIFICATION_CATEGORIES } from '@/soc/pages/Inbox.api';
import { RESOURCE_ACTIONS, resourceLabel } from '@/soc/pages/Roles.api';
import { SETTING_ANCHORS, SECTION_META_BY_ID } from '@/soc/pages/settings/settings-sections-meta';
import { dailyReviewLine } from '@/soc/pages/settings/automation';
import { huntTargetOpts } from '@/soc/components/audit/AuditInspector';
import { NotificationPrefs } from '@/soc/components/NotificationPrefs';

import { tabFromWord } from '../text';
import { scheduleSample } from './fixtures';

afterEach(() => {
  window.location.hash = '';
});

describe('placement (6.1)', () => {
  it('Hunts sits in the Workspace after Reports, needs hunts:read and is a lazy route', () => {
    const workspace = FEATURES.find((f) => f.children?.some((c) => c.id === 'hunts'));
    const ids = (workspace?.children ?? []).map((c) => c.id);
    expect(ids.indexOf('hunts')).toBe(ids.indexOf('reports') + 1);
    expect(workspace?.children?.find((c) => c.id === 'hunts')).toMatchObject({ label: 'Hunts', perm: { resource: 'hunts', action: 'read' } });
    expect(ROUTES.hunts).toBeDefined();
    expect(typeof ROUTES.hunts.element).not.toBe('function');
  });

  it('the address carries the tab, the report and the lead key, and nothing else', () => {
    window.location.hash = '#/hunts?tab=leads&run=hunt-5f6fae835d6f&lead=5f473db0532b841a';
    expect(pageFromHash()).toBe('hunts');
    expect(optsFromHash()).toMatchObject({ tab: 'leads', run: 'hunt-5f6fae835d6f', lead: '5f473db0532b841a' });
    // The router keeps only route tokens; the page reads an unknown tab as Reports.
    window.location.hash = '#/hunts?tab=%3Cscript%3E&lead=a%20b';
    expect(optsFromHash()?.tab).toBeUndefined();
    expect(optsFromHash()?.lead).toBeUndefined();
    expect(tabFromWord('everything')).toBe('reports');
    expect(pageHash('hunts', { run: 'hunt-5f6fae835d6f' })).toBe('#/hunts?run=hunt-5f6fae835d6f');
  });

  it('Roles lists the hunts resource with read, run and manage', () => {
    expect(RESOURCE_ACTIONS.hunts).toEqual(['read', 'run', 'manage']);
    expect(resourceLabel('hunts')).toBe('Hunts');
  });

  it('Settings registers the Daily event review anchor in Automation with its keywords', () => {
    const anchor = SETTING_ANCHORS.find((a) => a.anchor === 'automation-daily-event-review');
    expect(anchor).toMatchObject({ section: 'automation', label: 'Daily event review' });
    expect(anchor?.keywords).toEqual(expect.arrayContaining(['hunt', 'threat hunting', '06:00', 'morning review', 'random sample', 'first seen', 'rare']));
    expect(SECTION_META_BY_ID.automation).toBeDefined();
  });

  it('the Settings line says On with the next run, Off or Paused', () => {
    expect(dailyReviewLine(scheduleSample())).toBe('Daily event review: On, next run Thursday at 06:00 (UTC)');
    expect(dailyReviewLine({ ...scheduleSample(), state: 'off' })).toBe('Daily event review: Off');
    expect(dailyReviewLine({ ...scheduleSample(), state: 'paused' })).toBe('Daily event review: Paused');
    // Before the schedule is read the row says only its name; the Settings row shows a
    // loading state beside it, never "not loaded" (CX-9, automation.render.test.tsx).
    expect(dailyReviewLine(null)).toBe('Daily event review');
  });
});

describe('Jobs (6.1, 4.9.2)', () => {
  const run = {
    job_id: 'job-hunt',
    kind: 'hunt_run',
    status: 'succeeded',
    progress: { done: 7, total: 7, unit: 'methods' },
    params: { run_id: 'hunt-5f6fae835d6f' },
  } as unknown as BackgroundJob;

  it('names a hunt_run job as the review and opens its report', () => {
    expect(jobKindLabel('hunt_run')).toBe('Daily event review');
    expect(jobKindLabel('case_reinvestigate')).toBe('Case reinvestigate');
    expect(jobDestination(run)).toEqual({ page: 'hunts', opts: { run: 'hunt-5f6fae835d6f' } });
    // A run id that is not a route token never reaches the address.
    expect(pageHash('hunts', jobDestination({ ...run, params: { run_id: '../x' } } as unknown as BackgroundJob).opts)).toBe('#/hunts');
    expect(destinationActionLabel({ page: 'hunts' })).toBe('View result');
    expect(jobSummary({ ...run, status: 'failed', progress: { done: 0, total: 7, unit: 'methods' } } as BackgroundJob, jobKindLabel('hunt_run'))).toBe(
      'Daily event review failed before any methods completed.',
    );
  });

  it('follows the run and pause notices to the report or the Schedule tab, and refuses anything else', () => {
    expect(jobDestinationFromUrl('#/hunts?run=hunt-5f6fae835d6f')).toEqual({ page: 'hunts', opts: { run: 'hunt-5f6fae835d6f' } });
    expect(jobDestinationFromUrl('#/hunts?tab=schedule')).toEqual({ page: 'hunts', opts: { tab: 'schedule' } });
    expect(jobDestinationFromUrl('#/hunts')).toEqual({ page: 'hunts', opts: undefined });
    // Each key once, and only what the Hunts page's address carries (the router's grammar).
    expect(jobDestinationFromUrl('#/hunts?run=../cases')).toBeNull();
    expect(jobDestinationFromUrl('#/hunts?section=danger')).toBeNull();
    expect(jobDestinationFromUrl('#/hunts?tab=')).toBeNull();
    expect(jobDestinationFromUrl('#/hunts?run=hunt-5f6fae835d6f&run=hunt-000000000000')).toBeNull();
  });
});

describe('the Inbox category (4.9.2)', () => {
  it('lists hunt_report with its label and blurb, off unless the person turns it on', () => {
    expect(NOTIFICATION_CATEGORIES).toContain('hunt_report');
    expect(CATEGORY_META.hunt_report).toEqual({ label: 'Daily event review', blurb: 'The daily event review finished, or was paused.' });
    expect(DEFAULT_OFF_CATEGORIES.hunt_report).toBe("The review's owner and whoever starts a run get it unless they turn it off.");
  });

  it('the preferences matrix shows it off with its note, and other absent categories on', async () => {
    render(<NotificationPrefs />);
    const hunt = await screen.findByRole('switch', { name: 'Enable Daily event review notifications' });
    await waitFor(() => expect(hunt).toHaveAttribute('aria-checked', 'false'));
    expect(screen.getByTestId('notif-note-hunt_report')).toHaveTextContent(
      "Off by default. The review's owner and whoever starts a run get it unless they turn it off.",
    );
    // Off, its In-app cell reads off too (it never claims the inbox records it), while an
    // ordinary category keeps the always-on mark.
    expect(screen.getByTestId('notif-inapp-off-hunt_report')).toHaveAttribute('aria-label', 'In-app off');
    // Named images, so the cells are announced (an aria-label on a plain span is not).
    expect(screen.getByRole('img', { name: 'In-app off' })).toBe(screen.getByTestId('notif-inapp-off-hunt_report'));
    expect(screen.getAllByRole('img', { name: 'In-app always on' }).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('notif-inapp-off-mention')).toBeNull();
    fireEvent.click(hunt);
    await waitFor(() => expect(screen.queryByTestId('notif-inapp-off-hunt_report')).toBeNull());
    expect(screen.getByRole('switch', { name: 'Enable Mentions notifications' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Enable Assignments notifications' })).toHaveAttribute('aria-checked', 'false');
  });
});

describe('an audit record with a hunt target (6.1)', () => {
  it('opens the schedule, a report or a report with its lead', () => {
    expect(huntTargetOpts('schedule')).toEqual({ tab: 'schedule' });
    expect(huntTargetOpts('hunt-5f6fae835d6f')).toEqual({ run: 'hunt-5f6fae835d6f' });
    expect(huntTargetOpts('hunt-5f6fae835d6f.5f473db0532b841a')).toEqual({ run: 'hunt-5f6fae835d6f', lead: '5f473db0532b841a' });
    expect(huntTargetOpts('case-1')).toBeNull();
  });
});
