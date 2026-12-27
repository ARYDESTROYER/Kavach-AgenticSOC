/**
 * Round 17 (R17-SIGN review): the fresh sign-in dialog asks for the second factor.
 *
 * The server now checks the code on `POST /api/auth/reauth` for an account with
 * two-factor sign-in, so the dialog shows the one-time code entry for such an account
 * and no code field without it. A complete code is sent with the password; a code that
 * cannot be right is named and never sent; each refusal shows a fixed sentence.
 */
import * as React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';

const reauthMock = vi.fn();
let capturedGate: ((purpose?: string) => Promise<boolean>) | null = null;
let mfaEnabled = false;

vi.mock('@/lib/api', () => {
  class ApiError extends Error {
    status: number;
    body: unknown;
    constructor(status = 0, message = '', body?: unknown) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.body = body;
    }
  }
  return {
    ApiError,
    setReauthHandler: (fn: ((purpose?: string) => Promise<boolean>) | null) => {
      capturedGate = fn;
    },
    api: { auth: { reauth: (pw: string, code?: string) => reauthMock(pw, code) } },
  };
});

vi.mock('@/soc/auth', () => ({
  useOptionalAuth: () => ({ mfaEnabled }),
}));

import { ApiError } from '@/lib/api';
import { ReauthDialog } from '../ReauthDialog';

// I43: the code entry is a lazy chunk. Load it once before the file, so a case's one second
// wait for the code field never covers its first, cold load.
beforeAll(async () => {
  await import('@/soc/components/auth/ReauthCode');
});

beforeEach(() => {
  reauthMock.mockReset();
  capturedGate = null;
  mfaEnabled = false;
});

/** Open the gate as the api client would on a 401; `answer` is its parked result
 *  (wrapped, so awaiting the helper does not wait for the answer). */
async function openGate(): Promise<{ answer: Promise<boolean> }> {
  expect(capturedGate).toBeTruthy();
  let answer!: Promise<boolean>;
  await act(async () => {
    answer = capturedGate!();
  });
  await screen.findByRole('dialog', { name: 'Confirm your identity' });
  return { answer };
}

const refusal = (status: number, detail: Record<string, unknown>) =>
  new ApiError(status, 'refused', { detail });

describe('ReauthDialog: an account without two-factor', () => {
  it('shows no code field and sends the password alone', async () => {
    reauthMock.mockResolvedValue({ ok: true });
    render(<ReauthDialog active />);
    const { answer } = await openGate();
    expect(screen.queryByLabelText('Authentication code')).toBeNull();
    expect(screen.queryByText('Use a recovery code instead')).toBeNull();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    expect(reauthMock).toHaveBeenCalledWith('pw', undefined);
    await expect(answer).resolves.toBe(true);
  });

  it('asks for the code when the server says the account has two-factor', async () => {
    reauthMock.mockRejectedValueOnce(refusal(401, { code: 'reauth_required', reason: 'code_required' }));
    render(<ReauthDialog active />);
    void (await openGate());
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    const field = await screen.findByLabelText('Authentication code');
    expect(screen.getByText('Enter the 6-digit code from your authenticator app.')).toBeInTheDocument();
    expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    await waitFor(() => expect(field).toHaveFocus());
  });
});

describe('ReauthDialog: an account with two-factor', () => {
  beforeEach(() => {
    mfaEnabled = true;
  });

  it('shows the one-time code entry and sends a complete code with the password', async () => {
    reauthMock.mockResolvedValue({ ok: true });
    render(<ReauthDialog active />);
    const { answer } = await openGate();
    const field = await screen.findByLabelText('Authentication code');
    expect(field).toHaveAttribute('inputmode', 'numeric');
    expect(field).toHaveAttribute('maxlength', '6');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    // The sixth digit sends it, once.
    await act(async () => {
      fireEvent.change(field, { target: { value: '123 456' } });
    });
    expect(reauthMock).toHaveBeenCalledTimes(1);
    expect(reauthMock).toHaveBeenCalledWith('pw', '123456');
    await expect(answer).resolves.toBe(true);
  });

  it('waits for the password before a complete code is sent', async () => {
    render(<ReauthDialog active />);
    void (await openGate());
    const field = await screen.findByLabelText('Authentication code');
    await act(async () => {
      fireEvent.change(field, { target: { value: '123456' } });
    });
    expect(reauthMock).not.toHaveBeenCalled();
  });

  it('names a short code and spends no attempt', async () => {
    render(<ReauthDialog active />);
    void (await openGate());
    const field = await screen.findByLabelText('Authentication code');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    fireEvent.change(field, { target: { value: '12' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    expect(screen.getByText('Enter the 6-digit code.')).toBeInTheDocument();
    expect(reauthMock).not.toHaveBeenCalled();
  });

  it('a wrong code shows a fixed sentence, clears the code and keeps the dialog open', async () => {
    reauthMock.mockRejectedValueOnce(refusal(401, { code: 'reauth_required', reason: 'bad_code' }));
    render(<ReauthDialog active />);
    void (await openGate());
    const field = (await screen.findByLabelText('Authentication code')) as HTMLInputElement;
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    await act(async () => {
      fireEvent.change(field, { target: { value: '000000' } });
    });
    expect(await screen.findByText('That code is not correct. Try again.')).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(field).toHaveValue(''));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // Typing again clears the sentence.
    fireEvent.change(field, { target: { value: '1' } });
    expect(screen.queryByText('That code is not correct. Try again.')).toBeNull();
  });

  it('a locked account shows the lock sentence, never the server text', async () => {
    reauthMock.mockRejectedValueOnce(
      new ApiError(429, 'server words', { detail: { code: 'mfa_locked', message: 'server words' } }),
    );
    render(<ReauthDialog active />);
    void (await openGate());
    const field = await screen.findByLabelText('Authentication code');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    await act(async () => {
      fireEvent.change(field, { target: { value: '123456' } });
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many wrong codes. Wait a few minutes, then try again.',
    );
    expect(screen.queryByText('server words')).toBeNull();
  });

  it('takes a recovery code instead, and names a malformed one without sending it', async () => {
    reauthMock.mockResolvedValue({ ok: true });
    render(<ReauthDialog active />);
    const { answer } = await openGate();
    await screen.findByLabelText('Authentication code');
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code instead' }));
    const recovery = await screen.findByLabelText('Recovery code');
    expect(recovery).toHaveAttribute('inputmode', 'text');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    fireEvent.change(recovery, { target: { value: 'abc' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    expect(screen.getByText('Enter a recovery code in the form XXXX-XXXX.')).toBeInTheDocument();
    expect(reauthMock).not.toHaveBeenCalled();
    fireEvent.change(recovery, { target: { value: 'abcd-1234' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    expect(reauthMock).toHaveBeenCalledWith('pw', 'abcd-1234');
    await expect(answer).resolves.toBe(true);
  });

  it('a wrong password keeps its own sentence and the code', async () => {
    reauthMock.mockRejectedValueOnce(
      new ApiError(401, 'That password is not correct. Try again.', {
        detail: { code: 'reauth_required', reason: 'bad_password' },
      }),
    );
    render(<ReauthDialog active />);
    void (await openGate());
    const field = await screen.findByLabelText('Authentication code');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } });
    await act(async () => {
      fireEvent.change(field, { target: { value: '123456' } });
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('That password is not correct. Try again.');
    expect(screen.queryByText('That code is not correct. Try again.')).toBeNull();
    await waitFor(() => expect(screen.getByLabelText('Password')).toHaveFocus());
  });
});
