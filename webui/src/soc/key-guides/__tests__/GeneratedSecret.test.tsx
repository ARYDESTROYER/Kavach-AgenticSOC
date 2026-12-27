/**
 * Round 21 (KGD-D11, SPEC 5.9.5): the once-shown generated token or secret.
 */
import * as React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/clipboard', () => ({ copyText: async () => true }));

import { GeneratedSecret } from '../GeneratedSecret';

function Field({ fieldKey, saved = false }: { fieldKey: string; saved?: boolean }) {
  const [value, setValue] = React.useState('');
  return (
    <div>
      <input aria-label="Value" value={value} onChange={(e) => setValue(e.target.value)} />
      <GeneratedSecret fieldKey={fieldKey} value={value} saved={saved} onGenerate={setValue} />
    </div>
  );
}

beforeEach(() => {
  toast.success.mockReset();
  toast.error.mockReset();
});

describe('GeneratedSecret', () => {
  it('names a token and a secret, and the replacement when one is saved', () => {
    const { unmount } = render(<Field fieldKey="token" />);
    expect(screen.getByRole('button', { name: 'Generate a token' })).toBeInTheDocument();
    unmount();
    const second = render(<Field fieldKey="shared_secret" />);
    expect(screen.getByRole('button', { name: 'Generate a secret' })).toBeInTheDocument();
    second.unmount();
    render(<Field fieldKey="shared_secret" saved />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate a new secret' }));
    expect(screen.getByText('Your new secret')).toBeInTheDocument();
    expect(screen.getByText('Saving replaces the saved one, so update the sender too.')).toBeInTheDocument();
  });

  it('writes the value into the field, shows it once with Copy and keeps focus on the button', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<Field fieldKey="token" />);
    const button = screen.getByRole('button', { name: 'Generate a token' });
    button.focus();
    fireEvent.click(button);
    const value = (screen.getByLabelText('Value') as HTMLInputElement).value;
    expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(screen.getByTestId('generated-secret')).toHaveTextContent(value);
    expect(screen.getByText('Copy it now and give it to the sender. After you save, it is never shown again.')).toBeInTheDocument();
    expect(document.activeElement).toBe(button);
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(screen.getByText('A new token is ready. Copy it now.')).toBeInTheDocument();
    vi.useRealTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(toast.success).toHaveBeenCalledWith('Copied');
    for (const call of [...toast.success.mock.calls, ...toast.error.mock.calls]) {
      expect(JSON.stringify(call)).not.toContain(value);
    }
  });

  it('goes away once the field no longer holds the value', () => {
    render(<Field fieldKey="token" />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate a token' }));
    expect(screen.getByTestId('generated-secret')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'typed-by-hand' } });
    expect(screen.queryByTestId('generated-secret')).toBeNull();
  });
});
