/**
 * MfaSetupCard's code entry (Round 17): the confirm step uses the shared six-digit entry.
 *
 *  - One labelled field drawn as boxes, as many as the enrollment's URI asks for.
 *  - In Settings a complete code is checked on its own, once.
 *  - At sign-in (the mandated setup) a complete code waits for "I have saved my recovery
 *    codes", because a successful confirm is the sign-in and the codes are shown only now.
 *  - A refused code shows under the entry, clears it and keeps the focus there.
 *  - The API calls are unchanged.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { setupMock, confirmMock, enrollSetupMock, enrollConfirmMock } = vi.hoisted(() => ({
  setupMock: vi.fn(),
  confirmMock: vi.fn(),
  enrollSetupMock: vi.fn(),
  enrollConfirmMock: vi.fn(),
}));

vi.mock('@/lib/api', () => {
  class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
      this.name = 'ApiError';
    }
  }
  return {
    ApiError,
    api: {
      auth: {
        mfa: {
          setup: setupMock,
          confirm: confirmMock,
          enrollSetup: enrollSetupMock,
          enrollConfirm: enrollConfirmMock,
          disable: vi.fn(),
        },
      },
    },
  };
});
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn().mockResolvedValue(true) }));

import { MfaSetupCard } from '../MfaSetupCard';
import { ApiError } from '@/lib/api';

const SETUP = {
  secret: 'CODESECRET23456789',
  otpauth_uri: 'otpauth://totp/Acme:alice?secret=CODESECRET23456789&issuer=Acme&algorithm=SHA1&digits=6&period=30',
  recovery_codes: ['AAAA-1111', 'BBBB-2222'],
};

beforeEach(() => {
  setupMock.mockReset().mockResolvedValue({ ...SETUP });
  confirmMock.mockReset();
  enrollSetupMock.mockReset().mockResolvedValue({ ...SETUP });
  enrollConfirmMock.mockReset();
});

describe('MfaSetupCard: the code entry in Settings', () => {
  it('is one field over six boxes, checked once when complete', async () => {
    confirmMock.mockReturnValue(new Promise(() => undefined));
    render(<MfaSetupCard enabled={false} frameless autoStart onChanged={vi.fn()} onCancel={vi.fn()} />);
    const field = (await screen.findByLabelText('3. Enter the 6-digit code to finish')) as HTMLInputElement;
    expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    expect(field).toHaveAttribute('inputmode', 'numeric');
    expect(document.querySelectorAll('[data-otp-box]')).toHaveLength(6);
    fireEvent.paste(field, { clipboardData: { getData: () => '246 810' } });
    await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
    expect(confirmMock).toHaveBeenCalledWith('246810');
    // The button is busy, and a press sends nothing more.
    fireEvent.click(screen.getByRole('button', { name: 'Verify and turn on' }));
    expect(confirmMock).toHaveBeenCalledTimes(1);
  });

  it('draws eight boxes when the enrollment asks for eight digits', async () => {
    setupMock.mockResolvedValue({ ...SETUP, otpauth_uri: SETUP.otpauth_uri.replace('digits=6', 'digits=8') });
    render(<MfaSetupCard enabled={false} frameless autoStart onChanged={vi.fn()} onCancel={vi.fn()} />);
    const field = await screen.findByLabelText('3. Enter the 8-digit code to finish');
    expect(field).toHaveAttribute('maxlength', '8');
    expect(document.querySelectorAll('[data-otp-box]')).toHaveLength(8);
  });

  it('shows a refused code under the entry, clears it and keeps the focus there', async () => {
    confirmMock.mockRejectedValue(new ApiError(400, 'invalid code'));
    render(<MfaSetupCard enabled={false} frameless autoStart onChanged={vi.fn()} onCancel={vi.fn()} />);
    const field = (await screen.findByLabelText('3. Enter the 6-digit code to finish')) as HTMLInputElement;
    act(() => field.focus());
    fireEvent.change(field, { target: { value: '000000' } });
    const message = await screen.findByText('That code did not work. Enter the current code from your app.');
    const region = message.closest('[role="alert"]') as HTMLElement;
    expect(field.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field.getAttribute('aria-describedby')).toBe(region.id);
    await waitFor(() => expect(field).toHaveValue(''));
    await waitFor(() => expect(field).toHaveFocus());
    // Only one copy of the sentence: not also in the card's top alert.
    expect(screen.getAllByText('That code did not work. Enter the current code from your app.')).toHaveLength(1);
  });
});

describe('MfaSetupCard: the code entry at sign-in (mandated setup)', () => {
  it('waits for "I have saved my recovery codes" before a complete code signs in', async () => {
    enrollConfirmMock.mockResolvedValue({ user: { username: 'alice' } });
    const onComplete = vi.fn();
    render(<MfaSetupCard enabled={false} frameless pendingToken="pend-9" onComplete={onComplete} />);
    const field = (await screen.findByLabelText('3. Enter the 6-digit code to finish')) as HTMLInputElement;
    fireEvent.change(field, { target: { value: '135790' } });
    // Not sent: the recovery codes are not marked saved yet.
    expect(enrollConfirmMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Verify and sign in' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /I have saved my recovery codes/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    await waitFor(() => expect(enrollConfirmMock).toHaveBeenCalledWith('pend-9', '135790'));
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
  });

  it('checks a complete code on its own once the codes are marked saved', async () => {
    enrollConfirmMock.mockReturnValue(new Promise(() => undefined));
    render(<MfaSetupCard enabled={false} frameless pendingToken="pend-9" onComplete={vi.fn()} />);
    const field = (await screen.findByLabelText('3. Enter the 6-digit code to finish')) as HTMLInputElement;
    fireEvent.click(screen.getByRole('checkbox', { name: /I have saved my recovery codes/ }));
    fireEvent.change(field, { target: { value: '112233' } });
    await waitFor(() => expect(enrollConfirmMock).toHaveBeenCalledTimes(1));
    expect(enrollConfirmMock).toHaveBeenCalledWith('pend-9', '112233');
    expect(setupMock).not.toHaveBeenCalled();
    expect(confirmMock).not.toHaveBeenCalled();
  });
});
