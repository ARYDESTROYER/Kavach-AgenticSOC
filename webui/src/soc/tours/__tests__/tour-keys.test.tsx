/**
 * A tour step never takes the page's keyboard (Round 21 TOUR-D2, SPEC 12.2): with a step
 * shown, the page's modal checks read no dialog, while What's new still waits for it.
 */
import * as React from 'react';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { blockingDialogOpen } from '../../pages/casedetail/caseSheet';
import { anyLayerOpen } from '../../chat/shortcuts/useChatShortcuts';
import { anotherDialogOpen } from '../../onboarding';
import { TourCard } from '../TourCard';
import { TourSheet } from '../TourSheet';

const base = {
  idBase: 'tour-k',
  tourTitle: 'Triage a case',
  n: 1,
  total: 2,
  copy: { title: 'Your queue', body: 'Active holds open cases.' },
  missing: false,
  opening: null,
  busy: false,
  nextTour: null,
  onNext: vi.fn(),
  onBack: vi.fn(),
  onClose: vi.fn(),
  onNextTour: vi.fn(),
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('with a tour step shown', () => {
  it.each([
    ['the desktop card', () => <TourCard {...base} headingRef={React.createRef()} cardRef={React.createRef()} position={{ top: 0, left: 0 }} />],
    ['the phone sheet', () => <TourSheet {...base} headingRef={React.createRef()} sheetRef={React.createRef()} />],
  ])('%s blocks no page key and no hover card', (_name, make) => {
    render(make());
    expect(document.querySelector('[data-tour-step]')).not.toBeNull();
    // Case Manager and the case view (Alt+1 to Alt+6, `]`, `[`, `/`, J and K).
    expect(blockingDialogOpen()).toBe(false);
    // The chat composer's Escape (stops a running answer).
    expect(anyLayerOpen()).toBe(false);
    // CaseHoverCard's modal check, and every other `[role="dialog"][data-state="open"]` reader.
    expect(document.querySelector('[role="dialog"][data-state="open"]')).toBeNull();
    // What's new waits while a step shows.
    expect(anotherDialogOpen()).toBe(true);
  });
});
