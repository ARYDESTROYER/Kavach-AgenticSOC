/**
 * Round 21 (UIG2-D29, rules H2 and H3): the Runbooks library header holds one primary action,
 * New runbook, and its secondary actions in the menu slot: one More actions menu when there are
 * two, one ghost Export all button when there is one (Demo, a reader).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listRunbookLibrary: vi.fn(),
  getRunbookMetrics: vi.fn(),
  canManage: true,
}));

vi.mock('@/lib/api-runbooks', () => ({
  listRunbookLibrary: mocks.listRunbookLibrary,
  getRunbookTrials: () => new Promise(() => undefined),
  getRunbookMetrics: mocks.getRunbookMetrics,
  importRunbook: vi.fn(),
  exportRunbookMarkdown: vi.fn(),
}));

vi.mock('@/soc/components/Can', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/components/Can')>();
  return {
    ...actual,
    useCan: (resource: string, action: string) => (resource === 'runbooks' && action === 'manage' ? mocks.canManage : true),
  };
});

vi.mock('@/soc/runbooks/editor/RunbookEditor', () => ({ default: () => <div data-testid="editor-stub" /> }));

import { RouterProvider } from '@/soc/router';
import { TooltipProvider } from '@/ui/tooltip';

import Runbooks from '../Runbooks';
import { makeSummary } from '@/soc/runbooks/editor/__tests__/fixtures';

const LIBRARY = [
  makeSummary({ id: 'phishing-triage', title: 'Phishing triage', origin: 'operator', state: 'draft', live_version: null, draft_version: 1 }),
];

function renderPage() {
  return render(
    <TooltipProvider>
      <RouterProvider>
        <Runbooks />
      </RouterProvider>
    </TooltipProvider>,
  );
}

async function header(): Promise<HTMLElement> {
  await screen.findByRole('link', { name: 'Phishing triage' });
  await waitFor(() => expect(document.querySelector('[data-trials-panel]')).toBeTruthy());
  return document.querySelector('[data-page-header-actions]') as HTMLElement;
}

// I43: the library's Trials panel is a lazy chunk. Load it once before the file, so a case's one
// second wait for the library never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/runbooks/library/TrialsPanel');
});

describe('Runbooks library header', () => {
  beforeEach(() => {
    window.location.hash = '#/runbooks';
    mocks.listRunbookLibrary.mockReset();
    mocks.listRunbookLibrary.mockResolvedValue({ runbooks: LIBRARY, migration: null });
    mocks.getRunbookMetrics.mockReset();
    mocks.getRunbookMetrics.mockRejectedValue(new Error('not needed'));
  });

  it('with canWrite: New runbook and one More actions menu', async () => {
    mocks.canManage = true;
    renderPage();
    const end = await header();
    expect(within(end).getByRole('button', { name: 'New runbook' })).toBeInTheDocument();
    const menu = end.querySelector('[data-page-header-menu]') as HTMLElement;
    expect(menu).not.toBeNull();
    const more = within(menu).getByRole('button', { name: 'More actions' });
    expect(within(menu).queryByRole('button', { name: 'New runbook' })).toBeNull();
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
    fireEvent.keyDown(more, { key: 'Enter' });
    const items = within(await screen.findByRole('menu')).getAllByRole('menuitem').map((i) => i.textContent);
    expect(items).toEqual(['Import Markdown', 'Export all as Markdown']);
  });

  it('without: one ghost Export all named Export all as Markdown', async () => {
    mocks.canManage = false;
    renderPage();
    const end = await header();
    expect(within(end).queryByRole('button', { name: 'New runbook' })).toBeNull();
    expect(within(end).queryByRole('button', { name: 'More actions' })).toBeNull();
    const menu = end.querySelector('[data-page-header-menu]') as HTMLElement;
    const exportAll = within(menu).getByRole('button', { name: 'Export all as Markdown' });
    expect(exportAll).toHaveTextContent('Export all');
    expect(exportAll).not.toHaveAttribute('aria-haspopup');
    expect(within(menu).getAllByRole('button')).toHaveLength(1);
  });
});
