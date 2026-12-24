/**
 * The Help Center's Guided tours panel (Round 21 TOUR SPEC 5.8 item 1, 12.3; W11, W13): one row
 * per tour the viewer can take, labelled by its state, a start with the row's button as the
 * invoker, and the link to the switch that turns the offer back on.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe, toHaveNoViolations } from 'jest-axe';

import type { ReleaseIdentity } from '@/lib/release';
import { env, resetEnv } from '../../tours/__tests__/harness';
import { progressKey } from '../../tours/storage';

expect.extend(toHaveNoViolations);

const { startTourMock } = vi.hoisted(() => ({ startTourMock: vi.fn() }));

vi.mock('@/soc/auth', async () => (await import('../../tours/__tests__/harness')).authModule);
vi.mock('@/soc/prefs', async () => (await import('../../tours/__tests__/harness')).prefsModule);
vi.mock('@/soc/router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/router')>()),
  ...(await import('../../tours/__tests__/harness')).routerModule,
}));
vi.mock('@/soc/tours/entry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/tours/entry')>()),
  startTour: startTourMock,
}));

import Docs from '../Docs';

const release: ReleaseIdentity = { version: '0.2.2', channel: 'testing', commitSha: 'abc1234', buildTime: '2026-12-23T00:00:00Z' };

const rows = () => Array.from(document.querySelectorAll('[data-tour-row]')).map((row) => row.getAttribute('data-tour-row'));

beforeEach(() => {
  resetEnv();
  startTourMock.mockReset();
  startTourMock.mockResolvedValue(true);
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('the Guided tours panel', () => {
  it('lists the tours this viewer can take, in catalogue order', () => {
    env.grants = new Set(['cases:read', 'sources:read']);
    render(<Docs releaseIdentity={release} backendInfo={null} />);
    const panel = screen.getByTestId('docs-tours');
    expect(within(panel).getByText('Guided tours')).toBeVisible();
    expect(rows()).toEqual(['console', 'case-manager', 'chat', 'logs', 'sources']);
    expect(within(panel).getByText('Get to know the Console')).toBeVisible();
    expect(within(panel).getAllByText(/About 1 minute/).length).toBeGreaterThan(0);
  });

  it('labels each row by its state and starts the tour from its button', () => {
    env.prefs.set({ misc: { tours_seen: ['console.1'] }, loaded: true });
    window.sessionStorage.setItem(progressKey('ana'), JSON.stringify({ id: 'logs', version: 1, step: 'logs.query' }));
    render(<Docs releaseIdentity={release} backendInfo={null} />);
    const again = screen.getByRole('button', { name: 'Take it again: Get to know the Console' });
    expect(screen.getByRole('button', { name: 'Resume: Search logs' })).toBeVisible();
    const take = screen.getByRole('button', { name: 'Take the tour: Triage a case' });
    expect(document.querySelector('[data-tour-row="console"] [data-tour-state]')?.textContent).toBe('Taken');
    fireEvent.click(take);
    expect(startTourMock).toHaveBeenCalledWith('case-manager', { invoker: take, resume: false });
    fireEvent.click(screen.getByRole('button', { name: 'Resume: Search logs' }));
    expect(startTourMock).toHaveBeenLastCalledWith('logs', expect.objectContaining({ resume: true }));
    fireEvent.click(again);
    expect(startTourMock).toHaveBeenLastCalledWith('console', expect.objectContaining({ resume: false }));
  });

  it('links to the switch that turns the tour offer back on (W13)', () => {
    render(<Docs releaseIdentity={release} backendInfo={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tour offers in Settings' }));
    expect(env.navigate).toHaveBeenCalledWith('settings', { section: 'customization', anchor: 'tours-auto' });
  });

  it('has no axe violations', async () => {
    const { container } = render(<Docs releaseIdentity={release} backendInfo={null} />);
    expect(await axe(screen.getByTestId('docs-tours'))).toHaveNoViolations();
    expect(container).toBeTruthy();
  });
});
