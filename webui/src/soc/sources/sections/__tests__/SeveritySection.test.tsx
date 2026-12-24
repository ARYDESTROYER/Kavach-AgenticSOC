/**
 * Integration ruling I1 (SAFE-1): a source never holds both severity values and a severity ladder
 * maximum. The values are written on the 0 to 100 scale, so a ladder applied after them read every
 * event as Critical; the server refuses both (`422 source_severity_map_invalid`), and the Severity
 * section disables the ladder field beside the values with one sentence saying why, then enables it
 * once the values are removed.
 */
import * as React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

import { draftFrom, type SourceDraft } from '../../draft';
import { SeveritySection } from '../OtherSections';

const HOOK = {
  source_type: 'webhook',
  display_name: 'Webhook',
  category: 'transport',
  ingest_modes: ['push_http'],
  auth_fields: [],
  config_fields: [],
} as unknown as ConnectorManifest;

const WHY = 'Severity values already read on the 0 to 100 scale, so this source takes no ladder maximum. Remove them to set one.';

const HELD_BOTH =
  "An earlier version saved this ladder maximum beside the severity values. It is applied after them, so this source's events read at the wrong severity. Clear it, or remove the severity values.";

function draft(config: Record<string, unknown>, ceiling: number | null = null): SourceDraft {
  const src: SourceInstance = {
    id: 'wh-1',
    source_type: 'webhook',
    ingest_mode: 'push_http',
    config,
    severity_scale_max: ceiling,
  } as SourceInstance;
  return draftFrom(HOOK, src);
}

function Harness({ initial, push = true, suggested }: { initial: SourceDraft; push?: boolean; suggested?: number }) {
  const [d, setD] = React.useState(initial);
  return <SeveritySection draft={d} onChange={setD} push={push} suggested={suggested} />;
}

describe('SeveritySection beside severity values (ruling I1)', () => {
  it('disables the ladder field and says why', () => {
    render(<Harness initial={draft({ severity_value_map: { '1': 50, '2': 30, '*': 10 } })} suggested={10} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeDisabled();
    const why = screen.getByText(WHY);
    expect(field.getAttribute('aria-describedby')?.split(' ')).toContain(why.id);
    // The last test's suggestion is not offered for a field that cannot take it.
    expect(screen.queryByText(/The last test suggests/)).toBeNull();
  });

  it('enables the field and moves focus to it once the values are removed', async () => {
    render(<Harness initial={draft({ severity_value_map: { '1': 50, '*': 10 } })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove severity values' }));
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeEnabled();
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.queryByText(WHY)).toBeNull();
    fireEvent.change(field, { target: { value: '10' } });
    expect(field).toHaveValue('10');
  });

  it('lets a ladder an earlier version saved beside the values be cleared (NP-1)', async () => {
    render(<Harness initial={draft({ severity_value_map: { '1': 50, '*': 10 } }, 10)} />);
    const field = screen.getByLabelText('Severity ladder maximum');
    expect(field).toBeEnabled();
    expect(field).toHaveValue('10');
    const why = screen.getByText(HELD_BOTH);
    expect(field.getAttribute('aria-describedby')?.split(' ')).toContain(why.id);
    expect(screen.queryByText(WHY)).toBeNull();
    field.focus();
    fireEvent.change(field, { target: { value: '' } });
    // The field keeps focus while it is cleared (a field disabled under the caret drops it),
    // and the sentence says the source now takes no ladder maximum.
    expect(field).toBeEnabled();
    expect(field).toHaveFocus();
    expect(screen.getByText(WHY)).toBeInTheDocument();
    expect(screen.queryByText(HELD_BOTH)).toBeNull();
  });

  it('keeps the field for a push source without values and for a pull source', () => {
    const { unmount } = render(<Harness initial={draft({})} suggested={10} />);
    expect(screen.getByLabelText('Severity ladder maximum')).toBeEnabled();
    expect(screen.getByText(/The last test suggests 10\./)).toBeInTheDocument();
    expect(screen.queryByText(WHY)).toBeNull();
    unmount();
    render(<Harness initial={draft({ severity_value_map: { '1': 50 } })} push={false} />);
    expect(screen.getByLabelText('Severity ladder maximum')).toBeEnabled();
    expect(screen.queryByText(WHY)).toBeNull();
  });
});
