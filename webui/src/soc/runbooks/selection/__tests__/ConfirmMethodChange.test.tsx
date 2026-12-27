/**
 * The confirm before another selection method (Round 21, R21-RBS SPEC 8.2, 9.2 and 10): the
 * trials the viewer may open, the count of the others, the sentence for an unreadable list,
 * never shown when nothing would end, Cancel keeps the old method, focus starts on Cancel and
 * returns to the radio group.
 */
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ConfirmMethodChange, confirmNeeded } from '../ConfirmMethodChange';
import { affected } from './fixtures';

function Harness(props: Partial<React.ComponentProps<typeof ConfirmMethodChange>>) {
  const ref = React.useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = React.useState(true);
  return (
    <>
      <button ref={ref} type="button">
        The radio group
      </button>
      <ConfirmMethodChange
        open={open}
        from="rules"
        to="scored"
        affected={affected({ total: 1, trials: [{ runbook_id: 'phishing', title: 'Phishing', version: 3 }] })}
        onConfirm={vi.fn()}
        onClose={() => setOpen(false)}
        returnFocusRef={ref}
        {...props}
      />
    </>
  );
}

describe('ConfirmMethodChange', () => {
  it('lists the trials that end and says the comparison continues', () => {
    render(<Harness />);
    const dialog = screen.getByRole('alertdialog', { name: 'Change how runbooks are chosen?' });
    expect(dialog).toHaveTextContent(
      'From Rules to Weighted score. Running runbook trials end when you save, because a trial compares runbooks chosen one way.',
    );
    expect(within(dialog).getByRole('listitem')).toHaveTextContent('Phishing, version 3');
    expect(dialog).toHaveTextContent('The investigator log access comparison continues.');
    expect(within(dialog).getByRole('button', { name: 'Change method' })).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/[\u2013\u2014]|playbook/i);
  });

  it('counts the trials the viewer cannot open, so the list is never shorter than what ends', () => {
    render(<Harness affected={affected({ total: 3, trials: [{ runbook_id: 'a', title: 'A', version: 1 }], hidden: 2 })} />);
    expect(screen.getByText('and 2 more you cannot open')).toBeInTheDocument();
  });

  it('counts hidden trials alone when none can be listed', () => {
    render(<Harness affected={affected({ total: 1, trials: [], hidden: 1 })} />);
    expect(screen.getByText('1 trial you cannot open')).toBeInTheDocument();
  });

  it('says trials, if there are any, end when the list cannot be read', () => {
    render(<Harness affected={null} />);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Running runbook trials, if there are any, end when you save.');
  });

  it('is needed only when trials would end, or nobody can tell, and never in Demo Mode', () => {
    expect(confirmNeeded(null)).toBe(true);
    expect(confirmNeeded(affected({ total: 0 }))).toBe(false);
    expect(confirmNeeded(affected({ total: 2 }))).toBe(true);
    expect(confirmNeeded(affected({ total: 2, demo: true }))).toBe(false);
  });

  it('starts on Cancel, keeps the old method on Cancel and hands focus back', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    const keep = screen.getByRole('button', { name: 'Keep Rules' });
    await waitFor(() => expect(keep).toHaveFocus());
    await user.click(keep);
    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'The radio group' })).toHaveFocus());
  });

  it('changes the method on Confirm', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Change method' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
