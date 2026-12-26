/**
 * The lazy case preview, once loaded, arms every later case-bearing block on its first
 * render, with no swap of the link (`case-hover.test.tsx` covers the first block, while the
 * preview is still unloaded).
 *
 * I57: this was the second case of `case-hover.test.tsx` and relied on the first loading the
 * preview; with the cases shuffled it ran first and found the preview unloaded. Here an
 * earlier block loads it the way a pointer does, so the case holds in any order.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => () => undefined }));

import AnswerBlocks from '../AnswerBlocks';
import { galleryBlock } from '../__fixtures__/gallery';

// The link reads title then the case's id (no case number is sent yet, T14).
const TITLE = 'Brute force against vpn-gw-2 case-1052';

describe('case hover preview arming', () => {
  it('arms a later block at once, without any swap, once the preview is loaded', async () => {
    // An earlier block: a pointer entering it loads the preview, which then arms its link.
    const earlier = render(<AnswerBlocks blocks={[galleryBlock('open-cases')]} messageId="m1" />);
    await act(async () => {
      fireEvent.pointerEnter(screen.getByTestId('block-case-list').parentElement!);
      await import('@/soc/components/CaseHoverCard');
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByRole('link', { name: TITLE })).toHaveAttribute('data-state', 'closed'));
    earlier.unmount();

    // A later block is armed on its first render.
    render(<AnswerBlocks blocks={[galleryBlock('open-cases')]} messageId="m2" />);
    expect(screen.getByRole('link', { name: TITLE })).toHaveAttribute('data-state', 'closed');
  });
});
