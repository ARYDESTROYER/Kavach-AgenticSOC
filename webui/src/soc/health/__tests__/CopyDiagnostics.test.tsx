/**
 * Copy diagnostics (HEALTH SPEC 6.7, A43): the server's support summary is copied as JSON;
 * a refused clipboard opens a dialog with the JSON selected and returns focus to the button
 * when it closes; a failed read says so beside the button.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { CopyDiagnostics } from '../CopyDiagnostics';
import { supportSample } from './fixtures';

describe('Copy diagnostics (A43)', () => {
  it('copies the summary as JSON and says so politely', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const summary = supportSample();
      const copy = vi.fn().mockResolvedValue(true);
      render(<CopyDiagnostics read={vi.fn().mockResolvedValue(summary)} copy={copy} />);
      fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
      expect(copy).toHaveBeenCalledWith(JSON.stringify(summary, null, 2));
      expect(screen.getByRole('status').textContent).toBe('Diagnostics copied.');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1600);
      });
      expect(screen.getByRole('button', { name: 'Copy diagnostics' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the dialog with the JSON selected when the clipboard refuses, and returns focus', async () => {
    const summary = supportSample();
    render(<CopyDiagnostics read={vi.fn().mockResolvedValue(summary)} copy={vi.fn().mockResolvedValue(false)} />);
    const button = screen.getByRole('button', { name: 'Copy diagnostics' });
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Copy diagnostics' });
    expect(dialog.textContent).toContain('It holds no keys, addresses, names or case data.');
    const area = screen.getByRole('textbox', { name: 'Diagnostics summary' }) as HTMLTextAreaElement;
    expect(area.value).toBe(JSON.stringify(summary, null, 2));
    await waitFor(() => expect(document.activeElement).toBe(area));
    expect(area.selectionStart).toBe(0);
    expect(area.selectionEnd).toBe(area.value.length);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it('says the diagnostics could not be built when the read fails, and clears it on the next try', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(supportSample());
    render(<CopyDiagnostics read={read} copy={vi.fn().mockResolvedValue(true)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }));
    expect(await screen.findByTestId('health-copy-failed')).toHaveTextContent(
      'Could not build the diagnostics. Try again.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }));
    await waitFor(() => expect(screen.queryByTestId('health-copy-failed')).toBeNull());
  });
});
