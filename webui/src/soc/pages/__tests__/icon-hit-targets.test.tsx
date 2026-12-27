import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import type { Preferences } from '@/lib/types';
import { AdvancedSection } from '../settings/advanced';
import { ImportCard, ThreatIntelImportCard } from '../Knowledge';

// I35: Advanced draws the investigator log comparison, its own lazy chunk. Load it once before
// the file, so the Advanced case's first render never waits on a cold chunk that finishes loading
// after the case has ended, outside act.
beforeAll(async () => {
  await import('@/soc/pages/settings/investigator-logs-comparison');
});

describe('compact icon-control target standard', () => {
  it('keeps Advanced allowlist removal labelled and at least 24px', async () => {
    const update = vi.fn();
    render(
      <AdvancedSection
        prefs={{ auto_forward_allowlist: ['suspicious-login'] } as Preferences}
        update={update}
      />,
    );
    // The loaded chunk still resolves on the next turn: let the panel draw, and its read
    // settle, inside the case's own act.
    await act(async () => {});
    expect(screen.getByTestId('investigator-logs-comparison')).toBeInTheDocument();

    // Round 14 (W9a): the allowlist is the shared TagInput, so its chips use the same
    // labelled remove button as every other tag field (24px target, 12px glyph).
    const remove = screen.getByRole('button', { name: 'Remove suspicious-login' });
    expect(remove).toHaveClass('min-h-6', 'min-w-6', '[&_svg]:size-3');
    expect(remove.querySelector('svg')).not.toBeNull();
    fireEvent.click(remove);
    expect(update).toHaveBeenCalledWith({ auto_forward_allowlist: [] });
  });

  it('keeps document-import tag removal labelled and at least 24px', () => {
    render(<ImportCard onImported={vi.fn()} />);
    const input = screen.getByLabelText('Tags (optional)');
    fireEvent.change(input, { target: { value: 'cloud' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    // The shared TagInput (Round 12 polish): chips name their remove button "Remove {tag}".
    const remove = screen.getByRole('button', { name: 'Remove cloud' });
    expect(remove).toHaveClass('min-h-6', 'min-w-6', '[&_svg]:size-3');
    fireEvent.click(remove);
    expect(screen.queryByRole('button', { name: 'Remove cloud' })).toBeNull();
  });

  it('keeps threat-intel tag removal labelled and at least 24px', () => {
    render(<ThreatIntelImportCard onImported={vi.fn()} />);
    const input = screen.getByLabelText('Tags (optional)');
    fireEvent.change(input, { target: { value: 'campaign' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const remove = screen.getByRole('button', { name: 'Remove campaign' });
    expect(remove).toHaveClass('min-h-6', 'min-w-6', '[&_svg]:size-3');
    fireEvent.click(remove);
    expect(screen.queryByRole('button', { name: 'Remove campaign' })).toBeNull();
  });
});
