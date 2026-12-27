/**
 * Other methods on this case (Round 21, R21-RBS SPEC 8.4, 9.3 and 12.4): it loads when the
 * sheet opens and not before, holds its height while it loads, says what each method would
 * choose and why, never asks the model (a close call points to Suggest a runbook), expands a
 * Weighted score or Similar description row in place, and shows the honesty line.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { OtherMethods } from '../OtherMethods';
import { CASE_SELECTION } from './fixtures';

const read = vi.fn();

beforeEach(() => {
  read.mockReset().mockResolvedValue(CASE_SELECTION);
});

describe('OtherMethods', () => {
  it('loads only once the sheet is open, and holds its height while it loads', () => {
    read.mockReturnValue(new Promise(() => undefined));
    const { rerender } = render(<OtherMethods caseId="case-1" active={false} read={read} />);
    expect(read).not.toHaveBeenCalled();
    rerender(<OtherMethods caseId="case-1" active read={read} />);
    expect(read).toHaveBeenCalledWith('case-1', expect.anything());
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Loading other methods');
    expect(status.closest('.min-h-\\[15\\.5rem\\]') ?? status.parentElement?.closest('.min-h-\\[15\\.5rem\\]')).not.toBeNull();
  });

  it('says what each method would choose and why', async () => {
    render(<OtherMethods caseId="case-1" active read={read} rulesExplanation={null} />);
    const list = await screen.findByRole('list', { name: 'What each method would choose now' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent('Rules');
    expect(rows[0]).toHaveTextContent('No Applies when conditions match.');
    expect(rows[1]).toHaveTextContent('Weighted score (in use)');
    expect(rows[1]).toHaveTextContent('Score 0.51 for Brute force and password spray.');
    expect(rows[2]).toHaveTextContent('Not available in this release');
    expect(rows[3]).toHaveTextContent('Close call');
    expect(rows[3]).toHaveTextContent(
      'A close call between 3 runbooks: the AI would be asked. Use Suggest a runbook in Start runbook to ask it.',
    );
  });

  it('expands a Weighted score row in place to its factors', async () => {
    const user = userEvent.setup();
    render(<OtherMethods caseId="case-1" active read={read} />);
    const toggle = await screen.findByRole('button', { name: 'Show factors' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    const open = screen.getByRole('button', { name: 'Hide factors' });
    expect(open).toHaveAttribute('aria-expanded', 'true');
    const panel = document.getElementById(open.getAttribute('aria-controls') ?? '');
    expect(panel).not.toBeNull();
    expect(within(panel as HTMLElement).getByRole('list', { name: 'Weighted score factors' })).toBeInTheDocument();
  });

  it('shows the honesty line for a case created before facts were recorded', async () => {
    read.mockResolvedValue({ ...CASE_SELECTION, facts_recorded: false, note: 'This case was created before rule names and techniques were recorded.' });
    render(<OtherMethods caseId="case-1" active read={read} />);
    expect(await screen.findByText('This case was created before rule names and techniques were recorded.')).toBeInTheDocument();
  });

  it('shows the error with Try again', async () => {
    const user = userEvent.setup();
    read.mockRejectedValueOnce(new Error('What the other methods would choose could not be read.'));
    render(<OtherMethods caseId="case-1" active read={read} />);
    expect(await screen.findByText('What the other methods would choose could not be read.')).toHaveAttribute('role', 'alert');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('list', { name: 'What each method would choose now' })).toBeInTheDocument();
  });
});
