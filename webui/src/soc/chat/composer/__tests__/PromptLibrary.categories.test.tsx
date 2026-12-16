/**
 * The prompt library dialog's Round 13 additions (SPEC-chat §5.2, T30, T35), on the
 * dialog alone: `categories` opens it filtered to a start-screen pill (Hunt covers Hunt
 * and IOC, both chips pressed; any chip returns to the usual filters), the one-line
 * description, the row as Use, the bottom fade only while more rows are below, and UK
 * "Favourites".
 */
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));

import { HUNT_PROMPTS } from '@/lib/hunt-prompts';
import type { ChatContextInfo, ChatPrompt, ChatPromptCategory, ChatToolInfo } from '@/lib/types';
import { LIBRARY_DESCRIPTION, PromptLibraryDialog } from '../PromptLibrary';
import { filterPrompts, visibleStarters } from '../prompt-library';
import type { SavedPromptsController } from '../SavedPrompts';
import { ALL_TOOLS, makeContext } from './fixtures';

const OWN: ChatPrompt[] = [
  { id: 'p1', title: 'VPN anomalies', text: 'Any odd VPN logins for {user} this week?', category: 'hunt' },
  { id: 'p2', title: 'Phishing review', text: 'Summarise phishing cases.', favorite: true, category: 'triage' },
];

function controller(prompts: ChatPrompt[] = OWN): SavedPromptsController {
  return {
    prompts,
    state: 'ready',
    error: null,
    load: vi.fn(),
    save: vi.fn(async () => true),
    update: vi.fn(async () => true),
    remove: vi.fn(async () => true),
    saving: false,
    clearError: vi.fn(),
  };
}

function Host({
  categories,
  onUse = vi.fn(),
  context = makeContext(),
}: {
  categories?: ChatPromptCategory[];
  onUse?: () => void;
  context?: ChatContextInfo;
}) {
  const [open, setOpen] = React.useState(true);
  return (
    <PromptLibraryDialog
      open={open}
      onOpenChange={setOpen}
      controller={controller()}
      context={context}
      onUse={onUse}
      onCompose={vi.fn()}
      categories={categories}
    />
  );
}

const starterTitles = (dialog: HTMLElement) =>
  within(within(dialog).getByRole('region', { name: 'Starter prompts' }))
    .getAllByRole('listitem')
    .map((li) => li.querySelector('[data-row-title]')?.textContent);

describe('PromptLibraryDialog — Round 13', () => {
  it('opens filtered to a pill\'s categories, with both chips pressed', async () => {
    render(<Host categories={['hunt', 'ioc']} />);
    const dialog = await screen.findByRole('dialog', { name: 'Prompt library' });
    expect(within(dialog).getByRole('button', { name: 'Hunt' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('button', { name: 'IOC' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
    const expected = filterPrompts(visibleStarters(makeContext()), ['hunt', 'ioc'], '').map((p) => p.title);
    expect(expected.length).toBeGreaterThan(2);
    expect(starterTitles(dialog)).toEqual(expected);
    // The analyst's own prompts follow the same filter.
    const own = within(dialog).getByRole('region', { name: 'Your prompts' });
    expect(within(own).getAllByRole('listitem').map((li) => li.querySelector('[data-row-title]')?.textContent)).toEqual(['VPN anomalies']);
  });

  it('returns to the usual filters when a chip is chosen', async () => {
    const user = userEvent.setup();
    render(<Host categories={['reporting']} />);
    const dialog = await screen.findByRole('dialog', { name: 'Prompt library' });
    expect(within(dialog).getByRole('button', { name: 'Reporting' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'All' }));
    expect(within(dialog).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('button', { name: 'Reporting' })).toHaveAttribute('aria-pressed', 'false');
    expect(starterTitles(dialog)).toHaveLength(visibleStarters(makeContext()).length);
  });

  it('opens unfiltered without categories', async () => {
    render(<Host />);
    const dialog = await screen.findByRole('dialog', { name: 'Prompt library' });
    expect(within(dialog).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('says what it is for in one line, writes Favourites, and makes the row itself Use', async () => {
    const onUse = vi.fn();
    const user = userEvent.setup();
    render(<Host onUse={onUse} />);
    const dialog = await screen.findByRole('dialog', { name: 'Prompt library' });
    expect(dialog).toHaveAccessibleDescription(LIBRARY_DESCRIPTION);
    expect(within(dialog).getByRole('button', { name: 'Favourites' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Favourite VPN anomalies' })).toBeInTheDocument();
    expect(within(dialog).queryByText(/Favorite/)).toBeNull();
    await user.click(within(dialog).getByText('Phishing review'));
    expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ id: 'p2' }));
  });

  it('lists the six hunt promptbooks under All and under Hunt (Round 20, HUNT-D13)', async () => {
    // The fixture catalogue plus the entity and hunt tools the promptbooks name.
    const hunting: ChatToolInfo[] = (['investigate_entity', 'run_hunt', 'hunt_analyze'] as const).map((name) => ({
      ...ALL_TOOLS[0],
      name,
      label: name,
    }));
    const user = userEvent.setup();
    render(<Host context={makeContext({ tools: [...ALL_TOOLS, ...hunting] })} />);
    const dialog = await screen.findByRole('dialog', { name: 'Prompt library' });
    expect(within(dialog).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    const starters = () => within(dialog).getByRole('region', { name: 'Starter prompts' });
    const huntRows = () =>
      HUNT_PROMPTS.map((p) => starters().querySelector(`[data-prompt-id="starter:book-${p.slug}"]`) as HTMLElement | null);
    // All prompts: every one, as a Hunt promptbook with its steps.
    for (const [i, row] of huntRows().entries()) {
      expect(row, HUNT_PROMPTS[i].title).not.toBeNull();
      expect(row!.querySelector('[data-row-title]')).toHaveTextContent(HUNT_PROMPTS[i].title);
      expect(within(row!).getByTestId('prompt-meta')).toHaveTextContent('Hunt · Promptbook');
      expect(row!).toHaveTextContent(`${HUNT_PROMPTS[i].steps.length} steps`);
    }
    // Under the Hunt chip, still every one.
    await user.click(within(dialog).getByRole('button', { name: 'Hunt' }));
    expect(within(dialog).getByRole('button', { name: 'Hunt' })).toHaveAttribute('aria-pressed', 'true');
    for (const row of huntRows()) expect(row).not.toBeNull();
    expect(starterTitles(dialog)).toEqual(expect.arrayContaining(HUNT_PROMPTS.map((p) => p.title)));
  });

  it('hides the hunt promptbooks when the catalogue lacks their tools (fail closed)', async () => {
    render(<Host />);
    const dialog = await screen.findByRole('dialog', { name: 'Prompt library' });
    for (const p of HUNT_PROMPTS) expect(within(dialog).queryByText(p.title)).toBeNull();
  });

  it('fades the list only while more rows are below', async () => {
    render(<Host />);
    const dialog = await screen.findByRole('dialog', { name: 'Prompt library' });
    const list = within(dialog).getByTestId('prompt-library-list');
    // jsdom lays nothing out: nothing is below, so no fade.
    expect(list).not.toHaveAttribute('data-more-below');
    expect(list.className).not.toContain('mask-image');
  });
});
