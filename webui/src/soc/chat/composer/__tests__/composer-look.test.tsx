/**
 * The composer's look (Round 20 CHATUI D11, D29, SPEC 6.10; acceptance A23, look only).
 *
 * Send is a 32px circle named "Send" (neutral while it cannot send), Stop a dark circle
 * named "Stop"; the control chips are filled (`bg-muted`, no border); the Workspace frame
 * is one rounded panel with `shadow-elev1`, the same in every layout. The focus frame
 * keeps its own tests in `Composer.test.tsx` and `COMPOSER_FOCUS_FRAME` is not changed
 * here. The rest height (at most 88px) is measured in a real browser (M6).
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));

import { chipButton, chipStatic } from '../chip';
import { Harness, makeSpies, stubServer, type EngineSpies, type HarnessProps } from './harness';
import { makeContext } from './fixtures';

let spies: EngineSpies;
beforeEach(() => {
  spies = makeSpies();
  stubServer();
});

const tokens = (el: Element) => el.className.split(/\s+/);

function renderComposer(props: Partial<HarnessProps> = {}) {
  return render(<Harness spies={spies} context={makeContext()} {...props} />);
}

describe('the composer look (A23)', () => {
  it('draws Send as a 32px circle that is neutral while it cannot send', () => {
    renderComposer();
    const send = screen.getByRole('button', { name: 'Send' });
    expect(tokens(send)).toEqual(expect.arrayContaining(['size-8', 'rounded-full']));
    expect(send).toHaveAttribute('aria-disabled', 'true');
    expect(send.className).toMatch(/aria-disabled:bg-muted|bg-muted/);
    expect(send.className).not.toMatch(/(^|\s)bg-primary\/\d/);
  });

  it('draws Stop as a dark circle named "Stop"', () => {
    renderComposer({ busy: true });
    const stop = screen.getByRole('button', { name: 'Stop' });
    expect(tokens(stop)).toEqual(expect.arrayContaining(['size-8', 'rounded-full', 'bg-foreground', 'text-background']));
  });

  it('frames the Workspace composer as one raised panel', () => {
    renderComposer();
    const frame = screen.getByTestId('composer-frame');
    expect(tokens(frame)).toEqual(expect.arrayContaining(['rounded-xl', 'border', 'border-input', 'bg-card', 'shadow-elev1']));
  });

  it('gives the question field 16px text so a phone never zooms on focus', () => {
    renderComposer();
    const field = screen.getByRole('textbox', { name: 'Message the assistant' });
    expect(tokens(field)).toContain('text-lg');
  });

  it('fills the control chips (no border at rest)', () => {
    for (const chip of [chipButton, chipStatic]) {
      const classes = chip.split(/\s+/);
      expect(classes).toContain('bg-muted');
      expect(classes).toContain('h-7');
      expect(classes.filter((c) => c === 'border' || c.startsWith('border-'))).toEqual([]);
    }
    renderComposer();
    const lock = screen.getByRole('button', { name: 'Read-only. What can the assistant access?' });
    expect(tokens(lock)).toContain('bg-muted');
    expect(tokens(lock)).not.toContain('border');
  });
});
