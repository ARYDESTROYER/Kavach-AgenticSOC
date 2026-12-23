/**
 * Round 19 SRC (sources SPEC 5.4 "Wizard", 7.2 "WizardSourceFlow"): the setup wizard embeds
 * the same flow inline (no sheet); "Edit" opens Connect with the saved values and a lost
 * key reads "Enter again (lost at restart)" only on the source page; the save notice says
 * what the server confirmed.
 */
import * as React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ConnectorManifest, SourceInstance } from '@/lib/types';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, setupStatus: vi.fn().mockResolvedValue({ configured: {} }) } };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import { sourceSaveNotice, WizardSourceFlow } from '../WizardSourceFlow';

const ES = {
  source_type: 'elasticsearch',
  display_name: 'Elasticsearch',
  category: 'siem',
  ingest_modes: ['pull'],
  auth_fields: [
    { key: 'es_url', label: 'Elasticsearch URL', type: 'string', required: true },
    { key: 'es_api_key', label: 'API key (read-only)', type: 'password', secret: true },
  ],
  config_fields: [],
} as unknown as ConnectorManifest;

describe('WizardSourceFlow', () => {
  it('renders the flow inline, starting at Choose a connector', async () => {
    render(<WizardSourceFlow connectors={[ES]} onSaved={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByTestId('wizard-source-flow')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 3, name: 'Choose a connector' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('opens Edit on Connect with the saved values', async () => {
    const existing: SourceInstance = {
      id: 'es-1',
      source_type: 'elasticsearch',
      display_name: 'Prod ES',
      ingest_mode: 'pull',
      config: { es_url: 'https://es:9200', data_view_pattern: 'logs-*' },
      configured_secrets: ['es_api_key'],
    };
    render(<WizardSourceFlow connectors={[ES]} existing={existing} onSaved={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Connect' })).toBeInTheDocument();
    expect(screen.getByLabelText('Display name')).toHaveValue('Prod ES');
    expect(screen.getByLabelText('Source ID')).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Elasticsearch URL' })).toHaveValue('https://es:9200');
    expect(screen.getByText('Saved')).toBeInTheDocument();
    // Round 21 (KGD review KX-6): under the wizard's own steps the flow keeps no rail at any
    // width and names its step in line, so a key guide gets the form's full width.
    const rail = screen.getByRole('list', { name: 'Steps', hidden: true });
    expect(rail).not.toHaveClass('lg:block');
    expect(screen.getByText(/^Step \d+ of \d+/).querySelector('span')).not.toHaveClass('lg:hidden');
  });

  it('says only what the server confirmed', () => {
    const src = { id: 'a', source_type: 'x', is_primary: false };
    expect(sourceSaveNotice({ sources: [] }, 'a', { primaryRequested: false, demo: false }).tone).toBe('warning');
    expect(sourceSaveNotice({ sources: [src] }, 'a', { primaryRequested: false, demo: true }).text).toBe(
      'Saved. Real sources appear here after Demo mode is turned off.',
    );
    expect(sourceSaveNotice({ sources: [src] }, 'a', { primaryRequested: true, demo: false })).toEqual({
      tone: 'warning',
      text: 'Source saved. Only a pull source can be the primary source.',
    });
    expect(sourceSaveNotice({ sources: [src] }, 'a', { primaryRequested: false, demo: false, savedOff: true }).text).toMatch(/turned off/);
  });
});
