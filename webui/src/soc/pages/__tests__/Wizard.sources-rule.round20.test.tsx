/**
 * Round 20 (REL part 2a): the Data sources stage draws one rule above the source flow.
 *
 * The documentation captures showed two horizontal rules framing an empty band above
 * "New source": the stage heading's rule, then the flow's own top rule, with the saved
 * list (hidden while the flow is open) drawing nothing between them. The flow now has no
 * rule of its own, so the heading's rule is the only one above it, whether no source,
 * one source or several are saved, and whether a source is added or edited. The saved
 * list keeps its own frame when the flow is closed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { listConnectorsMock, listSourcesMock, demoStatusMock, authMeMock, rolesGetMock } = vi.hoisted(() => ({
  listConnectorsMock: vi.fn(),
  listSourcesMock: vi.fn(),
  demoStatusMock: vi.fn(),
  authMeMock: vi.fn(),
  rolesGetMock: vi.fn(),
}));

vi.mock('@/lib/api', () => {
  const ok = (v: unknown) => vi.fn().mockResolvedValue(v);
  return {
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    ApiError: class ApiError extends Error {},
    api: {
      setupStatus: ok({ setup_complete: false, configured: {} }),
      listConnectors: listConnectorsMock,
      listSources: listSourcesMock,
      deleteSource: ok({ ok: true, sources: [] }),
      upsertSource: ok({ ok: true, sources: [] }),
      getSettings: ok({ prefs: {} }),
      putSettings: ok({ ok: true }),
      completeSetup: ok({ ok: true }),
      auth: { me: authMeMock, logout: ok({ ok: true }) },
      roles: { get: rolesGetMock },
      demo: {
        status: demoStatusMock,
        enable: ok({ mode: 'seeded', active: true }),
        disable: ok({ mode: 'off', active: false }),
        reset: ok({ mode: 'off', active: false }),
      },
    },
  };
});

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
  Toaster: () => null,
}));

// The stepped flow itself is out of scope here: its body draws no rule above "New source".
vi.mock('@/soc/sources/add/WizardSourceFlow', () => ({
  WizardSourceFlow: () => <div data-testid="source-flow-stub">Choose a connector</div>,
}));

import { TooltipProvider } from '@/ui/tooltip';
import { AuthProvider } from '../../auth';
import { DemoProvider } from '../../demo';
import Wizard from '../Wizard';

const CONNECTORS = [
  { source_type: 'elasticsearch', display_name: 'Elasticsearch', category: 'siem', ingest_modes: ['pull'], fields: [] },
  { source_type: 'webhook', display_name: 'Generic Webhook', category: 'transport', ingest_modes: ['push'], fields: [] },
];

function saved(id: string, name: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    source_type: 'elasticsearch',
    display_name: name,
    enabled: true,
    is_primary: false,
    ingest_mode: 'pull',
    config: {},
    configured_secrets: ['api_key'],
    ...extra,
  };
}

const ONE = [saved('es-1', 'Production SIEM', { is_primary: true })];
const SEVERAL = [
  saved('es-1', 'Production SIEM', { is_primary: true }),
  saved('es-2', 'Lab SIEM'),
  { ...saved('hook-1', 'Firewall webhook'), source_type: 'webhook', ingest_mode: 'push', configured_secrets: [] },
];

/** Class tokens that draw a horizontal line across an element's box. */
const RULE_ABOVE_TOKENS = ['border-t', 'border-y', 'border'];
const RULE_ANY_TOKENS = ['border-t', 'border-b', 'border-y', 'border', 'divide-y'];

/**
 * Every element in the setup pane that draws a horizontal rule above `target`: an element
 * before it in document order with a top, bottom or full border, or an ancestor with a top
 * border. Screen-reader-only text draws nothing.
 */
function rulesAbove(target: HTMLElement): HTMLElement[] {
  const pane = document.getElementById('setup-main');
  if (!pane) throw new Error('setup pane missing');
  return Array.from(pane.querySelectorAll<HTMLElement>('*')).filter((element) => {
    const tokens = (typeof element.className === 'string' ? element.className : '').split(/\s+/);
    if (tokens.includes('sr-only')) return false;
    const position = element.compareDocumentPosition(target);
    if (position & Node.DOCUMENT_POSITION_CONTAINED_BY) {
      return RULE_ABOVE_TOKENS.some((token) => tokens.includes(token));
    }
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) {
      return RULE_ANY_TOKENS.some((token) => tokens.includes(token));
    }
    return false;
  });
}

function renderWizard() {
  return render(
    <TooltipProvider>
      <AuthProvider>
        <DemoProvider>
          <Wizard onComplete={vi.fn()} />
        </DemoProvider>
      </AuthProvider>
    </TooltipProvider>,
  );
}

async function openSources() {
  const user = userEvent.setup();
  renderWizard();
  await user.click(await screen.findByRole('button', { name: /Data sources/i }));
  const heading = await screen.findByRole('heading', { level: 1, name: /Connect the systems you already use/i });
  return { user, heading };
}

/** The stage heading's own rule: the block that holds the h1. */
function headingRule(heading: HTMLElement): HTMLElement {
  const block = heading.parentElement;
  if (!block) throw new Error('heading block missing');
  return block;
}

describe('Wizard Data sources: one rule above the source flow (Round 20 REL 2a)', () => {
  beforeEach(() => {
    listConnectorsMock.mockReset().mockResolvedValue({ connectors: CONNECTORS });
    listSourcesMock.mockReset().mockResolvedValue({ sources: [] });
    demoStatusMock.mockReset().mockResolvedValue({ mode: 'off', active: false });
    authMeMock.mockReset().mockResolvedValue({ auth_enabled: false, authenticated: true, user: null });
    rolesGetMock
      .mockReset()
      .mockResolvedValue({ roles: [], default_role: 'analyst_tier1', rbac_enabled: false, matrix: {} });
  });

  it('draws only the heading rule above New source when no source is saved', async () => {
    const { user, heading } = await openSources();
    await user.click(await screen.findByRole('button', { name: /Add your first source/ }));
    await screen.findByTestId('source-flow-stub');
    const label = screen.getByText('New source');
    expect(rulesAbove(label)).toEqual([headingRule(heading)]);
  });

  it('draws only the heading rule above New source when one source is saved', async () => {
    listSourcesMock.mockResolvedValue({ sources: ONE });
    const { user, heading } = await openSources();
    await screen.findByText('Production SIEM');
    await user.click(screen.getByRole('button', { name: /^Add source$/ }));
    await screen.findByTestId('source-flow-stub');
    // The saved list is hidden while the flow is open, so it frames nothing either.
    expect(screen.queryByText('Production SIEM')).toBeNull();
    expect(rulesAbove(screen.getByText('New source'))).toEqual([headingRule(heading)]);
  });

  it('draws only the heading rule above Edit source when several sources are saved', async () => {
    listSourcesMock.mockResolvedValue({ sources: SEVERAL });
    const { user, heading } = await openSources();
    const row = (await screen.findByText('Lab SIEM')).closest('div.flex.flex-col') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: /Edit/ }));
    await screen.findByTestId('source-flow-stub');
    expect(rulesAbove(screen.getByText('Edit source'))).toEqual([headingRule(heading)]);
  });

  it('keeps the saved list framed by its own rules while the flow is closed', async () => {
    listSourcesMock.mockResolvedValue({ sources: SEVERAL });
    await openSources();
    await screen.findByText('Firewall webhook');
    const list = screen.getByText('Lab SIEM').closest('.divide-y') as HTMLElement;
    expect(list.className.split(/\s+/)).toEqual(expect.arrayContaining(['divide-y', 'border-y']));
    await waitFor(() => expect(list.children).toHaveLength(3));
  });
});
