/**
 * The prompt library's chat tour line (Round 21 TOUR SPEC 5.8 item 5, 12.3): filtered to app
 * help (the Learn the app pill or the App help chip), a line offers the chat tour; the dialog
 * closes, then the tour starts. Any other filter shows no line.
 */
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { startTourMock } = vi.hoisted(() => ({ startTourMock: vi.fn() }));

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));
vi.mock('@/soc/auth', async () => (await import('../../../tours/__tests__/harness')).authModule);
vi.mock('@/soc/tours/entry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/tours/entry')>()),
  startTour: startTourMock,
}));

import type { ChatPromptCategory } from '@/lib/types';
import { resetEnv } from '../../../tours/__tests__/harness';
import { PromptLibraryDialog } from '../PromptLibrary';
import type { SavedPromptsController } from '../SavedPrompts';
import { makeContext } from './fixtures';

const controller: SavedPromptsController = {
  prompts: [],
  state: 'ready',
  error: null,
  load: vi.fn(),
  save: vi.fn(async () => true),
  update: vi.fn(async () => true),
  remove: vi.fn(async () => true),
  saving: false,
  clearError: vi.fn(),
};

function Host({ categories, onOpenChange }: { categories?: ChatPromptCategory[]; onOpenChange: (open: boolean) => void }) {
  const [open, setOpen] = React.useState(true);
  return (
    <PromptLibraryDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        setOpen(next);
      }}
      controller={controller}
      context={makeContext()}
      onUse={vi.fn()}
      onCompose={vi.fn()}
      categories={categories}
    />
  );
}

beforeEach(() => {
  resetEnv();
  startTourMock.mockReset();
  startTourMock.mockResolvedValue(true);
  window.sessionStorage.clear();
});

describe('the prompt library and the chat tour', () => {
  it('offers the chat tour when filtered to app help, closing the dialog first', async () => {
    const order: string[] = [];
    const onOpenChange = vi.fn((open: boolean) => order.push(open ? 'open' : 'close'));
    startTourMock.mockImplementation(async () => {
      order.push('start');
      return true;
    });
    const user = userEvent.setup();
    render(<Host categories={['app_help']} onOpenChange={onOpenChange} />);
    const dialog = await screen.findByRole('dialog', { name: 'Prompt library' });
    const line = within(dialog).getByTestId('prompt-library-tour');
    expect(line).toHaveTextContent('New to chat?');
    await user.click(within(line).getByRole('button', { name: 'Take the chat tour' }));
    expect(order).toEqual(['close', 'start']);
    expect(startTourMock).toHaveBeenCalledWith('chat', expect.objectContaining({ resume: false }));
  });

  it('says Resume the tour while the chat tour is paused in this tab', async () => {
    window.sessionStorage.setItem('soc.tour.progress:ana', JSON.stringify({ id: 'chat', version: 1, step: 'chat.scope' }));
    render(<Host categories={['app_help']} onOpenChange={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'Prompt library' });
    expect(within(dialog).getByRole('button', { name: 'Resume the tour' })).toBeVisible();
  });

  it('shows no line for another filter or no filter', async () => {
    const { unmount } = render(<Host categories={['hunt']} onOpenChange={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Prompt library' });
    expect(screen.queryByTestId('prompt-library-tour')).toBeNull();
    unmount();
    render(<Host onOpenChange={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Prompt library' });
    expect(screen.queryByTestId('prompt-library-tour')).toBeNull();
  });
});
