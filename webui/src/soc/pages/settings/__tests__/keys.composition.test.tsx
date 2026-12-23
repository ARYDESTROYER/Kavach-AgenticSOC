import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('@/soc/theme', () => ({ useTheme: () => ({ isDark: false }) }));

import type { ConfiguredStatus } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { KeysSection } from '../keys';
import { SettingsSectionContext } from '../primitives';
import { SECTION_META_BY_ID } from '../settings-sections-meta';

describe('KeysSection composition', () => {
  it('groups write-only credentials under the one Settings-wide save contract', () => {
    // The Settings shell hands every section its registry title and help (one source).
    const meta = SECTION_META_BY_ID.keys;
    const { container } = render(
      <TooltipProvider>
        <SettingsSectionContext.Provider value={{ title: meta.title, help: meta.help }}>
          <KeysSection
            configured={{ openai_api_key: true } as ConfiguredStatus}
            draft={{ openai_api_key: 'replacement' }}
            setDraft={vi.fn()}
            saving={false}
            readOnly={false}
          />
        </SettingsSectionContext.Provider>
      </TooltipProvider>,
    );

    // Round 14 (C9 option A): three groups, each a titled panel of key rows.
    expect(container.querySelectorAll('[data-settings-group]')).toHaveLength(3);
    for (const title of ['Data access', 'AI runtime', 'Threat intelligence']) {
      expect(screen.getByRole('heading', { name: title, level: 3 })).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: 'Secret keys', level: 2 })).toBeInTheDocument();
    // No per-section save: the Settings save bar saves keys; the explanation is the help tip.
    expect(screen.queryByRole('button', { name: 'Update keys' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About Secret keys' })).toBeInTheDocument();
    expect(screen.queryByText(/write-only/i)).not.toBeInTheDocument();
  });

  it('disables write-only inputs while the Settings save is in flight', () => {
    render(
      <TooltipProvider>
        <KeysSection
          configured={{} as ConfiguredStatus}
          draft={{}}
          setDraft={vi.fn()}
          saving
          readOnly={false}
        />
      </TooltipProvider>,
    );

    expect(screen.getByLabelText('OpenAI API key')).toBeDisabled();
  });

  it('shows the key guides under five rows and writes the deployment pattern in (Round 21, KGD)', async () => {
    const { container } = render(
      <TooltipProvider>
        <KeysSection
          configured={{} as ConfiguredStatus}
          draft={{}}
          setDraft={vi.fn()}
          saving={false}
          readOnly={false}
          logPatterns="soc-logs-*, all-logs-*"
        />
      </TooltipProvider>,
    );
    const rows = [...container.querySelectorAll<HTMLElement>('[data-setting-row="field"]')];
    const guided = rows.filter((row) => within(row).queryByRole('button', { name: 'Where do I find this?' }));
    expect(guided.map((row) => row.querySelector('label')?.textContent)).toEqual([
      'Elasticsearch read-only API key',
      'OpenAI API key',
      'Anthropic API key',
      'AbuseIPDB API key',
      'VirusTotal API key',
    ]);
    expect(screen.getByText("Read-only key for the deployment's own log indices.")).toBeInTheDocument();
    expect(screen.getByText('IP reputation. The same key as on its enrichment panel.')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(guided[0]).getByRole('button', { name: 'Where do I find this?' }));
    });
    const panel = await within(guided[0]).findByTestId('key-guide-panel');
    expect(within(panel).getByTestId('key-guide-code-3')).toHaveTextContent('"names": ["soc-logs-*", "all-logs-*"]');
    expect(within(panel).getAllByText('Uses the index patterns this deployment reads.').length).toBeGreaterThan(0);
  });
});
