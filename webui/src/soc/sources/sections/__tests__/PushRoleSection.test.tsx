/**
 * Round 21 SRC part 2 (SRC-D11, SPEC 6.3, 13.2): what a push source sends. No role reads "Not
 * chosen yet" with nothing selected; Events and Alerts write `config.role`; Alerts warns that each
 * record becomes its own case; a saved ignore shows a third choice; read only disables it.
 */
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest } from '@/lib/types';
import { draftFrom, type SourceDraft } from '../../draft';
import { PUSH_ROLE_ALERTS_WARNING, PUSH_ROLE_NOT_CHOSEN, PushRoleSection, pushRole } from '../PushRoleSection';

const HOOK = { source_type: 'webhook', display_name: 'Webhook', category: 'transport', ingest_modes: ['push_http'], auth_fields: [], config_fields: [] } as unknown as ConnectorManifest;

function Harness({ initial, readOnly }: { initial: Record<string, unknown>; readOnly?: boolean }) {
  const [draft, setDraft] = React.useState<SourceDraft>({ ...draftFrom(HOOK, null), config: initial });
  return (
    <>
      <PushRoleSection draft={draft} onChange={setDraft} readOnly={readOnly} />
      <output data-testid="role">{String(draft.config.role ?? '')}</output>
    </>
  );
}

describe('PushRoleSection', () => {
  it('says how the source is routed until someone chooses, with nothing selected', () => {
    render(<Harness initial={{}} />);
    expect(screen.getByRole('heading', { name: 'What this source sends' })).toBeInTheDocument();
    expect(screen.getByText(PUSH_ROLE_NOT_CHOSEN)).toBeInTheDocument();
    expect(screen.getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(screen.queryByRole('radio', { name: 'Ignore' })).toBeNull();
  });

  it('writes Events to config.role, and warns for Alerts', () => {
    render(<Harness initial={{}} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Events' }));
    expect(screen.getByTestId('role')).toHaveTextContent('events');
    expect(screen.queryByText(PUSH_ROLE_NOT_CHOSEN)).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Alerts' }));
    expect(screen.getByTestId('role')).toHaveTextContent('alerts');
    expect(screen.getByText(PUSH_ROLE_ALERTS_WARNING)).toBeInTheDocument();
  });

  it('shows a saved ignore as a third choice', () => {
    render(<Harness initial={{ role: 'ignore' }} />);
    expect(screen.getByRole('radio', { name: 'Ignore' })).toHaveAttribute('aria-checked', 'true');
    expect(pushRole({ config: { role: 'ignore' } })).toBe('ignore');
    expect(pushRole({ config: { role: 'other' } })).toBeNull();
  });

  it('is read only in Demo mode and without the manage grant', () => {
    const onChange = vi.fn();
    render(<PushRoleSection draft={{ ...draftFrom(HOOK, null), config: { role: 'events' } }} onChange={onChange} readOnly />);
    screen.getAllByRole('radio').forEach((r) => expect(r).toBeDisabled());
    fireEvent.click(screen.getByRole('radio', { name: 'Alerts' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
