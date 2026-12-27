/**
 * The page header's `menu` slot (Round 21 UIG2-D7, rules H2 to H4): the page's secondary
 * actions after the primary action, in one trailing container. jsdom has no layout, so the
 * phone and desktop rows are pinned by their classes.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TooltipProvider } from '@/ui/tooltip';

import { PageHeader } from '../PageHeader';

function renderHeader(ui: React.ReactElement) {
  return render(<TooltipProvider>{ui}</TooltipProvider>);
}

const outerRow = (container: HTMLElement) =>
  (container.querySelector('[data-page-header-title-row]') as HTMLElement).parentElement?.parentElement as HTMLElement;

describe('PageHeader menu', () => {
  it('menu renders after actions in one trailing container', () => {
    const { container } = renderHeader(
      <PageHeader title="Audit log" actions={<button type="button">Export</button>} menu={<button type="button">Shortcuts</button>} />,
    );
    const trailing = container.querySelectorAll('[data-page-header-actions]');
    expect(trailing).toHaveLength(1);
    const buttons = Array.from(trailing[0].querySelectorAll('button')).map((b) => b.textContent);
    expect(buttons).toEqual(['Export', 'Shortcuts']);
  });

  it('menu carries data-page-header-menu', () => {
    renderHeader(<PageHeader title="Inbox" menu={<button type="button">Preferences</button>} />);
    const menu = screen.getByRole('button', { name: 'Preferences' }).closest('[data-page-header-menu]');
    expect(menu).not.toBeNull();
    expect(menu).toHaveAttribute('data-page-header-menu', '');
  });

  it('menu alone keeps the header row a row on every width', () => {
    const { container } = renderHeader(<PageHeader title="Runbooks" menu={<button type="button">Export all</button>} />);
    const row = outerRow(container);
    expect(row.className).not.toMatch(/(^|\s)flex-col(\s|$)/);
    expect(row).toHaveClass('flex-row');
    const trailing = container.querySelector('[data-page-header-actions]') as HTMLElement;
    expect(trailing.className).not.toMatch(/(^|\s)w-full(\s|$)/);
    expect(trailing).toHaveClass('min-h-8');
  });

  it('with actions the trailing container takes a line below 640px', () => {
    const { container } = renderHeader(
      <PageHeader title="Audit log" actions={<button type="button">Export</button>} menu={<button type="button">Shortcuts</button>} />,
    );
    const row = outerRow(container);
    expect(row).toHaveClass('flex-col', 'sm:flex-row');
    const trailing = container.querySelector('[data-page-header-actions]') as HTMLElement;
    expect(trailing).toHaveClass('w-full', 'sm:w-auto');
  });

  it('DOM order is title, actions, menu', () => {
    renderHeader(
      <PageHeader
        title="Logs"
        controls={<button type="button">Range</button>}
        actions={<button type="button">Back to the answer</button>}
        menu={<button type="button">Shortcuts</button>}
      />,
    );
    const order = [
      screen.getByRole('heading', { level: 1, name: 'Logs' }),
      screen.getByRole('button', { name: 'Range' }),
      screen.getByRole('button', { name: 'Back to the answer' }),
      screen.getByRole('button', { name: 'Shortcuts' }),
    ];
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('no trailing container without actions or menu', () => {
    const { container } = renderHeader(<PageHeader title="Personas" />);
    expect(container.querySelector('[data-page-header-actions]')).toBeNull();
    expect(container.querySelector('[data-page-header-menu]')).toBeNull();
  });
});
