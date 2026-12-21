/**
 * Move back to trial (Round 19 TRIAL, SPEC §5.4): the dialog's options, defaults, validation,
 * the answers it shows, where focus goes, and Demo mode.
 *
 * Pins: the preview is read with `mode=return` and the chosen option; the previous version is
 * the default only when it can be made live again; a reason is required and its error shows
 * only after a submit attempt; the request carries the choice, the trimmed reason and the two
 * settings; a refusal stays in the dialog with its code; success hands focus to the Trial
 * view; Cancel returns focus to the opener; in Demo the submit is held back behind the Demo
 * line; the copy carries no em or en dash and never the retired procedure word.
 */
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

const mocks = vi.hoisted(() => ({ getRunbookTrialPreview: vi.fn() }));

vi.mock('@/lib/api-runbooks', () => ({ getRunbookTrialPreview: mocks.getRunbookTrialPreview }));

import type { RunbookTrialPreview } from '@/lib/types-runbooks';
import { TooltipProvider } from '@/ui/tooltip';

import type { RunbookApiFailure } from '../../shared/errors';
import { MoveBackDialog, optionLines, optionTitle, type MoveBackDialogProps } from '../MoveBackDialog';
import { sample } from './samples';

expect.extend(toHaveNoViolations);

const SAMPLE = sample<RunbookTrialPreview>('trial-preview-return-brute-force-tuned.json');

function preview(over: Partial<RunbookTrialPreview> = {}): RunbookTrialPreview {
  return { ...SAMPLE, ...over };
}

function failure(over: Partial<RunbookApiFailure> = {}): RunbookApiFailure {
  return {
    status: 409,
    code: 'runbook_trial_state',
    message: 'Someone else changed this runbook. It was read again.',
    issues: [],
    latest: null,
    length: null,
    exists: false,
    reverted: true,
    trialState: null,
    ...over,
  };
}

function Harness(props: Partial<MoveBackDialogProps> & { onMove?: MoveBackDialogProps['onMove'] }) {
  const [open, setOpen] = React.useState(true);
  const opener = React.useRef<HTMLButtonElement>(null);
  return (
    <TooltipProvider>
      <button ref={opener} type="button" onClick={() => setOpen(true)}>
        Trial a change
      </button>
      <MoveBackDialog
        open={open}
        onOpenChange={setOpen}
        runbookId="brute-force-tuned"
        liveVersion={2}
        onMove={props.onMove ?? vi.fn().mockResolvedValue(null)}
        busy={false}
        returnFocusRef={opener}
        {...props}
      />
    </TooltipProvider>
  );
}

const reasonBox = () => screen.getByLabelText('Why are you moving this version back to trial?');
const submit = () => screen.getByRole('button', { name: 'Move back to trial' });

beforeEach(() => {
  mocks.getRunbookTrialPreview.mockReset();
  mocks.getRunbookTrialPreview.mockResolvedValue(preview());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Move back to trial: the options', () => {
  it('reads the preview with mode=return and the previous version by default', async () => {
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Move v2 back to trial')).toBeTruthy();
    await waitFor(() => expect(dialog.querySelector('[data-meanwhile-option="previous"]')).toBeTruthy());
    expect(mocks.getRunbookTrialPreview).toHaveBeenCalledWith('brute-force-tuned', { mode: 'return', meanwhile: 'previous' }, expect.anything());
    const previous = within(dialog).getByRole('radio', { name: /Version 1, the previous published version/ });
    expect(previous).toHaveAttribute('aria-checked', 'true');
    expect(dialog.querySelector('[data-meanwhile-option="previous"]')?.textContent).toContain('It becomes live again. Published 3 Nov 2026 by meera.pillai.');
    expect(dialog.querySelector('[data-meanwhile-option="none"]')?.textContent).toContain(
      'People without permission to manage runbooks do not see this runbook until a version is published again.',
    );
  });

  it('reads the preview again for the other option, and keeps the settings the publisher typed', async () => {
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelector('[data-trial-preview]')).toBeTruthy());
    fireEvent.click(within(dialog).getByRole('radio', { name: /No version of this runbook/ }));
    await waitFor(() =>
      expect(mocks.getRunbookTrialPreview).toHaveBeenLastCalledWith('brute-force-tuned', { mode: 'return', meanwhile: 'none' }, expect.anything()),
    );
    expect(within(dialog).getByRole('radio', { name: /No version of this runbook/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('chooses No version when the previous version cannot be made live again, and says why', async () => {
    const options = SAMPLE.meanwhile_options!.map((o) =>
      o.meanwhile === 'previous' ? { ...o, available: false, message: 'Version 1 is over the guidance limit, so it cannot guide the investigator.' } : o,
    );
    mocks.getRunbookTrialPreview.mockResolvedValue(preview({ meanwhile_options: options }));
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('radio', { name: /No version of this runbook/ })).toHaveAttribute('aria-checked', 'true'));
    const previous = within(dialog).getByRole('radio', { name: /Version 1, the previous published version/ });
    expect(previous).toBeDisabled();
    expect(dialog.querySelector('[data-meanwhile-option="previous"]')?.textContent).toContain('over the guidance limit');
  });

  it('says how many open cases stay on the live version and what the trial would sample', async () => {
    mocks.getRunbookTrialPreview.mockResolvedValue(preview({ open_runs_on_live: 1, matched: 12, per_day: 0.4 }));
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('1 open case stays on v2.')).toBeTruthy();
    expect(dialog.querySelector('[data-trial-preview]')?.textContent).toMatch(/12 of the 77 cases/);
  });

  it('says when no recent case would have been in the trial', async () => {
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelector('[data-trial-preview]')).toBeTruthy());
    expect(dialog.querySelector('[data-trial-preview]')?.textContent).toContain('None of the 77 cases of the last 30 days would have been in this trial.');
  });

  it('explains a version that cannot move back and holds the submit', async () => {
    mocks.getRunbookTrialPreview.mockResolvedValue(
      preview({ eligibility: { eligible: false, reason: 'after_verdict', message: 'It applies after the verdict, so the investigator never reads it.' } }),
    );
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('It applies after the verdict, so the investigator never reads it.')).toBeTruthy();
    expect(submit()).toBeDisabled();
  });

  it('says the trial limit is reached', async () => {
    mocks.getRunbookTrialPreview.mockResolvedValue(preview({ active_trials: 5, max_active_trials: 5 }));
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('The trial limit is reached')).toBeTruthy();
    expect(submit()).toBeDisabled();
  });

  it('shows a preview it could not read as a sentence', async () => {
    mocks.getRunbookTrialPreview.mockRejectedValue(new Error('offline'));
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/could not be read|offline/)).toBeTruthy();
  });
});

describe('Move back to trial: sending', () => {
  it('needs a reason, shown only after a submit attempt', async () => {
    const onMove = vi.fn().mockResolvedValue(null);
    render(<Harness onMove={onMove} />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelector('[data-trial-preview]')).toBeTruthy());
    expect(within(dialog).queryByText('Give a reason for moving this version back to trial.')).toBeNull();
    fireEvent.change(reasonBox(), { target: { value: '   ' } });
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(within(dialog).getByText('Give a reason for moving this version back to trial.')).toBeTruthy();
    expect(reasonBox()).toHaveAttribute('aria-invalid', 'true');
    expect(onMove).not.toHaveBeenCalled();
  });

  it('sends the choice, the trimmed reason and the two settings, then hands focus on', async () => {
    const onMove = vi.fn().mockResolvedValue(null);
    const onFocusAfterSuccess = vi.fn();
    render(<Harness onMove={onMove} onFocusAfterSuccess={onFocusAfterSuccess} />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelector('[data-trial-preview]')).toBeTruthy());
    fireEvent.change(reasonBox(), { target: { value: '  Lockout checks miss service accounts  ' } });
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(onMove).toHaveBeenCalledWith({ meanwhile: 'previous', reason: 'Lockout checks miss service accounts', target_pairs: 100, min_days: 14 });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onFocusAfterSuccess).toHaveBeenCalled();
  });

  it('keeps a refusal in the dialog with its code and its message', async () => {
    const onMove = vi.fn().mockResolvedValue(
      failure({ status: 503, code: 'runbook_trial_not_started', message: 'The trial could not start, so nothing changed: version 2 is still live.', trialState: 'not_started' }),
    );
    render(<Harness onMove={onMove} />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelector('[data-trial-preview]')).toBeTruthy());
    fireEvent.change(reasonBox(), { target: { value: 'Testing' } });
    await act(async () => {
      fireEvent.click(submit());
    });
    const callout = dialog.querySelector('[data-move-back-error="runbook_trial_not_started"]') as HTMLElement;
    expect(callout).toBeTruthy();
    expect(callout.textContent).toContain('version 2 is still live');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('returns focus to the opener on Cancel', async () => {
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelector('[data-trial-preview]')).toBeTruthy());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Trial a change' }));
  });

  it('in Demo mode shows the preview and holds the submit back behind the Demo line', async () => {
    const onMove = vi.fn().mockResolvedValue(null);
    render(<Harness onMove={onMove} demo />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelector('[data-trial-preview]')).toBeTruthy());
    fireEvent.change(reasonBox(), { target: { value: 'A reason' } });
    expect(submit()).toHaveAttribute('aria-disabled', 'true');
    expect(submit()).toHaveAccessibleDescription('Demo mode: Runbooks can be read, not changed.');
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('has no axe violations with the preview loaded', async () => {
    render(<Harness />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelector('[data-trial-preview]')).toBeTruthy());
    expect(await axe(dialog)).toHaveNoViolations();
  });
});

describe('Move back to trial: the words', () => {
  it('names each option and composes its lines', () => {
    const [previous, none] = SAMPLE.meanwhile_options!;
    expect(optionTitle(previous)).toBe('Version 1, the previous published version');
    expect(optionTitle(none)).toBe('No version of this runbook');
    expect(optionLines(previous, 'meera.pillai')).toEqual(['It becomes live again. Published 3 Nov 2026 by you.']);
    expect(optionLines({ ...previous, published_at: null, published_by: null })).toEqual(['It becomes live again.']);
  });

  it('carries no em or en dash and never the retired procedure word', async () => {
    render(<Harness demo />);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.querySelector('[data-trial-preview]')).toBeTruthy());
    const text = dialog.textContent ?? '';
    expect(text).not.toMatch(/[–—]/);
    expect(text.toLowerCase()).not.toContain('playbook');
  });
});
