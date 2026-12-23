/**
 * The automatic What's new tells the tour offer what it did (Round 21 TOUR-D3, D16): opening
 * the welcome marks this browser tab and settles `'opened'`; nothing to show settles
 * `'nothing'`; a re-open from the page sets neither.
 */
import * as React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReleaseNotes } from '../notes';

const { state, FIXTURE } = vi.hoisted(() => {
  const FIXTURE: ReleaseNotes = {
    schema: 1,
    latest: '0.3.0.2027-02-01',
    releases: [
      {
        version: '0.3.0', status: 'released', date: '2027-02-01', title: 'Three', summary: 'The third line.',
        docs: 'releases/0.3.0/', records: [],
        updates: [
          {
            id: '0.3.0.2027-02-01', date: '2027-02-01', title: 'February', highlights: [
              { id: 'tabs', kind: 'improved', area: 'cases', title: 'Case tabs', summary: 'Alt+6 opens Chat.', details: [],
                featured: true, requires: null, open: null, tour: null, help: null, screenshot: null },
            ],
          },
        ],
      },
    ],
  };
  return { state: { misc: {} as Record<string, unknown>, patchMisc: vi.fn(async () => true) }, FIXTURE };
});

vi.mock('../notes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../notes')>()),
  RELEASE_NOTES: FIXTURE,
}));
vi.mock('../../prefs', () => ({ usePrefs: () => ({ prefs: { misc: state.misc }, patchMisc: state.patchMisc }) }));
vi.mock('../../auth', () => ({ useAuth: () => ({ username: 'ana', hasPermission: () => true }) }));
vi.mock('../../theme', () => ({ useTheme: () => ({ isDark: false }) }));
vi.mock('../../router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../router')>()),
  useNavigateOptional: () => vi.fn(),
  useRoute: () => ({ page: 'overview', opts: undefined, navigate: vi.fn() }),
}));

import WhatsNewHost from '../WhatsNewHost';
import { pushedKey, resetWhatsNewOutcome, wasPushed, whatsNewSettled } from '../../onboarding';

beforeEach(() => {
  resetWhatsNewOutcome();
  window.sessionStorage.clear();
  state.misc = {};
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe("What's new and the tour offer", () => {
  it('opening the automatic welcome marks the tab and settles opened', async () => {
    render(<WhatsNewHost openDelayMs={0} />);
    expect(await screen.findByTestId('whats-new-dialog')).toBeInTheDocument();
    expect(whatsNewSettled()).toBe('opened');
    expect(wasPushed('ana')).toBe(true);
    expect(window.sessionStorage.getItem(pushedKey('ana'))).toBe('1');
  });

  it('nothing to show settles nothing and leaves the tab unmarked', () => {
    state.misc = { whats_new_seen: FIXTURE.latest };
    render(<WhatsNewHost openDelayMs={0} />);
    expect(whatsNewSettled()).toBe('nothing');
    expect(wasPushed('ana')).toBe(false);
  });

  it('a re-open from the page sets neither', async () => {
    state.misc = { whats_new_seen: FIXTURE.latest };
    render(<WhatsNewHost force openDelayMs={0} />);
    expect(await screen.findByTestId('whats-new-dialog')).toBeInTheDocument();
    expect(whatsNewSettled()).toBeNull();
    expect(wasPushed('ana')).toBe(false);
  });
});
