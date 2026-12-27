/**
 * Round 19 top bar (UIX SPEC 5.1, sweep 9 and 29).
 *
 * - The release chip is neutral for Testing and Stable and turns to the warning tone only
 *   on a build identity mismatch or incomplete provenance.
 * - The source notice leaves the bar: it is a section of the release badge's popover,
 *   marked by a dot on the chip and ", source update noticed" in the chip's name.
 * - "Updates unavailable" leaves the bar, never its explanation: the popover names the
 *   cause ("Unavailable on this deployment" or "Update status could not be read") and its
 *   "Why" opens the existing update sheet with the blockers; closing the sheet returns
 *   focus to the release badge. Only a viewer who may apply updates sees the row.
 * - The breadcrumb leaf of a page whose id is also a child's id is the child's label.
 */
import * as React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import type { SystemUpdateStatusResponse } from '@/lib/types';
import type { UpstreamReleaseNotice } from '@/lib/upstream-release';
import type { DeploymentUpgradeState } from '../hooks/useDeploymentUpgrade';

const h = vi.hoisted(() => ({
  role: 'super_admin' as string,
  authEnabled: true,
  canApply: true,
  upgrade: null as null | Partial<DeploymentUpgradeState>,
}));

vi.mock('@/lib/api', () => {
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  return {
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    ApiError: class ApiError extends Error {
      status = 0;
    },
    request: vi.fn().mockResolvedValue({ approvals: 0 }),
    api: {
      get: ok({ unread: 0, items: [] }),
      post: ok({ ok: true }),
      put: ok({}),
      del: ok({}),
      auth: { me: ok({ auth_enabled: false, authenticated: false, user: null }) },
      roles: { get: ok({ roles: [], default_role: '', rbac_enabled: false, matrix: {} }) },
      getBranding: ok({
        org_name: '', product_name: '', logo_data_url: '', favicon_data_url: '',
        accent_color: '', accent_color2: '', theme: '', login_subtitle: '',
      }),
      prefs: {
        effective: ok({
          terminology: {}, theme_mode: 'dark', saved_views: [], pinned_view_ids: [],
          tables: {}, last_list_state: {}, misc: {},
          org: { terminology: {}, default_theme: 'dark', default_saved_views: [], default_pinned_view_ids: [] },
        }),
        putUser: ok({}),
      },
      demo: { status: ok({ mode: 'off', active: false, run_id: null }), enable: ok({}) },
      health: ok({ es_connected: true, store_type: 'memory', version: 'test' }),
      account: { get: ok({}) },
      search: ok({ query: '', cases: [], sources: [], nav: [] }),
    },
  };
});

vi.mock('../auth', async (original) => {
  const actual = await original<typeof import('../auth')>();
  return {
    ...actual,
    useAuth: () => ({
      authEnabled: h.authEnabled,
      rbacEnabled: true,
      isAuthenticated: true,
      username: 'Admin',
      role: h.role,
      mustChangePassword: false,
      loading: false,
      loadError: false,
      sessionEnded: null,
      refresh: async () => null,
      logout: async () => undefined,
      hasPermission: (resource: string, action: string) =>
        resource === 'system_updates' ? action === 'read' || h.canApply : true,
    }),
  };
});

const capability: SystemUpdateStatusResponse['capability'] = {
  supported: false,
  blockers: [{ code: 'no_supervisor', message: 'No update supervisor is installed.', remediation: 'Run the bootstrap.' }],
  warnings: [],
  scope: {
    deployment_profile: 'standalone_compose_postgres_v1',
    state_backend: 'postgres',
    components_updated: [],
    infrastructure_not_updated: ['postgres', 'redis'],
  },
  supervisor: { available: false, protocol_version: '1', updater_version: '0.1.2' },
  bootstrap_required: false,
} as unknown as SystemUpdateStatusResponse['capability'];

const unsupportedStatus = {
  capability,
  current: { version: '0.2.1', channel: 'testing', commit_sha: 'abc123' },
  release_discovery: { state: 'idle', checked_at: null, branch: 'main', observed_release: null, issue: null },
  active_job: null,
  last_job: null,
  checked_at: '2026-12-12T00:00:00Z',
} as unknown as SystemUpdateStatusResponse;

vi.mock('../hooks/useDeploymentUpgrade', () => ({
  useDeploymentUpgrade: () => {
    const [progressOpen, setProgressOpen] = React.useState(false);
    return {
      checking: false,
      preparing: false,
      starting: false,
      status: null,
      job: null,
      preflight: null,
      receipt: null,
      error: null,
      connection: 'connected',
      needsBrowserActivation: false,
      checkNow: vi.fn(async () => undefined),
      prepare: vi.fn(async () => undefined),
      dismissPreflight: vi.fn(),
      start: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
      rollback: vi.fn(async () => undefined),
      ...(h.upgrade ?? {}),
      progressOpen,
      setProgressOpen,
    } as DeploymentUpgradeState;
  },
}));

import { ThemeProvider } from '../theme';
import { PrefsProvider } from '../prefs';
import { AuthProvider } from '../auth';
import { DemoProvider } from '../demo';
import { RouterProvider } from '../router';
import { TooltipProvider } from '@/ui/tooltip';
import { AppShell, ReleaseBadge } from '../AppShell';
import { systemUpdateUnavailableCause } from '../components/SystemUpdateControl';
import type { PageId } from '../nav';

function setViewport(mobile: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('max-width') ? mobile : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
  });
}

function renderShell(page: PageId = 'overview') {
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <AuthProvider>
          <PrefsProvider>
            <DemoProvider>
              <RouterProvider>
                <AppShell page={page} onNavigate={vi.fn()}>
                  <div>routed content</div>
                </AppShell>
              </RouterProvider>
            </DemoProvider>
          </PrefsProvider>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

const identity = { version: '0.2.1', channel: 'testing' as const, commitSha: 'abc123', buildTime: '2026-12-12T00:00:00Z' };
const buildInfo = (patch: Record<string, unknown> = {}) => ({
  service: 'tlsoc-agentic-triage',
  version: '0.2.1',
  release_channel: 'testing',
  commit_sha: 'abc123',
  build_time: '2026-12-12T00:00:00Z',
  state_backend: 'postgres',
  ocsf_version: '1.4.0',
  ...patch,
});

const notice: UpstreamReleaseNotice = {
  kind: 'version',
  candidate: {
    channel: 'testing',
    branch: 'Testing',
    state: 'available',
    version: '0.2.2',
    commit_sha: 'source1234567890',
    commit_url: 'https://github.com/example/repository/commit/source1234567890',
    source_url: 'https://github.com/example/repository/tree/Testing',
    checked_at: '2026-12-12T08:00:00Z',
    stale: false,
    error_code: null,
    error_message: null,
  },
};

beforeEach(() => {
  window.localStorage.clear();
  setViewport(false);
  h.role = 'super_admin';
  h.authEnabled = true;
  h.canApply = true;
  h.upgrade = null;
});

// I43: the release badge's popover body is a lazy chunk. Load it once before the file, so a case's
// one second wait for the popover never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/components/ReleaseDetails');
});

describe('ReleaseBadge (Round 19)', () => {
  it('is neutral for Testing and Stable alike', () => {
    const { unmount } = render(<ReleaseBadge consoleIdentity={identity} buildInfo={buildInfo()} />);
    expect(screen.getByTestId('release-badge')).toHaveAttribute('data-release-tone', 'outline');
    unmount();
    render(
      <ReleaseBadge
        consoleIdentity={{ ...identity, channel: 'stable' }}
        buildInfo={buildInfo({ release_channel: 'stable' })}
      />,
    );
    expect(screen.getByTestId('release-badge')).toHaveAttribute('data-release-tone', 'outline');
    expect(screen.getByTestId('release-badge')).toHaveTextContent('v0.2.1·Stable');
  });

  it('turns to the warning tone on a mismatch or incomplete provenance', () => {
    const { unmount } = render(
      <ReleaseBadge consoleIdentity={identity} buildInfo={buildInfo({ commit_sha: 'different' })} />,
    );
    expect(screen.getByTestId('release-badge')).toHaveAttribute('data-release-tone', 'warning');
    unmount();
    render(<ReleaseBadge consoleIdentity={{ ...identity, commitSha: 'unknown' }} />);
    expect(screen.getByTestId('release-badge')).toHaveAttribute('data-release-tone', 'warning');
  });

  it('carries a source notice as a popover section, marked by a dot and the name', async () => {
    render(<ReleaseBadge consoleIdentity={identity} buildInfo={buildInfo()} sourceNotice={notice} />);
    const badge = screen.getByTestId('release-badge');
    expect(within(badge).getByTestId('release-badge-source-dot')).toHaveAttribute('aria-hidden');
    expect(badge.getAttribute('aria-label')).toMatch(/, source update noticed$/);
    fireEvent.click(badge);
    const section = await screen.findByTestId('upstream-source-notice-section');
    expect(section).toHaveTextContent('v0.2.2 is available upstream');
    expect(within(section).getByRole('link', { name: /Review source commit/ })).toHaveAttribute(
      'href',
      notice.candidate.commit_url,
    );
  });

  it('has no dot and no section without a notice', async () => {
    render(<ReleaseBadge consoleIdentity={identity} buildInfo={buildInfo()} />);
    const badge = screen.getByTestId('release-badge');
    expect(within(badge).queryByTestId('release-badge-source-dot')).toBeNull();
    fireEvent.click(badge);
    await screen.findByText(/Testing is the fail-safe default/);
    expect(screen.queryByTestId('upstream-source-notice-section')).toBeNull();
  });

  it.each([
    ['unsupported', 'Unavailable on this deployment'],
    ['unreadable', 'Update status could not be read'],
  ] as const)('names the %s cause in a System updates row; Why opens and closes the popover', async (cause, words) => {
    const onWhy = vi.fn();
    render(<ReleaseBadge consoleIdentity={identity} buildInfo={buildInfo()} systemUpdate={{ cause, onWhy }} />);
    fireEvent.click(screen.getByTestId('release-badge'));
    const row = await screen.findByTestId('release-badge-update-row');
    expect(row).toHaveTextContent('System updates');
    expect(row).toHaveTextContent(words);
    fireEvent.click(within(row).getByRole('button', { name: 'Why' }));
    expect(onWhy).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByTestId('release-badge-update-row')).toBeNull());
  });
});

describe('systemUpdateUnavailableCause', () => {
  const base = { checking: false, job: null, status: null, connection: 'connected' } as unknown as DeploymentUpgradeState;
  it('reads unsupported, unreadable or nothing, as the trigger would', () => {
    expect(systemUpdateUnavailableCause({ ...base, status: unsupportedStatus })).toBe('unsupported');
    expect(
      systemUpdateUnavailableCause({
        ...base,
        status: { ...unsupportedStatus, capability: { ...capability, bootstrap_required: true } },
      }),
    ).toBeNull();
    expect(systemUpdateUnavailableCause({ ...base, connection: 'unavailable' })).toBe('unreadable');
    expect(systemUpdateUnavailableCause({ ...base, connection: 'unavailable', checking: true })).toBeNull();
    expect(systemUpdateUnavailableCause(base)).toBeNull();
    // An active or failed job outranks both, as in the trigger's own order.
    expect(
      systemUpdateUnavailableCause({
        ...base,
        status: unsupportedStatus,
        job: { status: 'failed' } as DeploymentUpgradeState['job'],
      }),
    ).toBeNull();
  });
});

describe('AppShell top bar (Round 19)', () => {
  it('keeps no source notice chip in the bar', async () => {
    renderShell();
    await screen.findByTestId('top-bar-breadcrumb');
    expect(screen.queryByTestId('upstream-source-notice')).toBeNull();
  });

  it.each([
    ['unsupported', { status: unsupportedStatus }, 'Unavailable on this deployment'],
    ['unreadable', { connection: 'unavailable' as const }, 'Update status could not be read'],
  ])('moves "Updates unavailable" (%s) into the release popover; Why opens the sheet', async (_cause, upgrade, words) => {
    h.upgrade = upgrade as Partial<DeploymentUpgradeState>;
    renderShell();
    await screen.findByTestId('top-bar-breadcrumb');
    expect(screen.queryByTestId('system-update-button')).toBeNull();
    expect(screen.queryByRole('button', { name: /System update/ })).toBeNull();
    const badge = screen.getByTestId('release-badge');
    fireEvent.click(badge);
    const row = await screen.findByTestId('release-badge-update-row');
    expect(row).toHaveTextContent(words);
    await act(async () => {
      fireEvent.click(within(row).getByRole('button', { name: 'Why' }));
    });
    const sheet = await screen.findByRole('dialog', { name: 'System update' });
    if (_cause === 'unsupported') {
      expect(within(sheet).getByText(/No update supervisor is installed\. Run the bootstrap\./)).toBeInTheDocument();
    }
    await act(async () => {
      fireEvent.keyDown(sheet, { key: 'Escape' });
    });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'System update' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('release-badge')));
  });

  it('shows no update row without the control permission', async () => {
    h.upgrade = { status: unsupportedStatus };
    h.canApply = false;
    renderShell();
    await screen.findByTestId('top-bar-breadcrumb');
    fireEvent.click(screen.getByTestId('release-badge'));
    await screen.findByText(/Testing is the fail-safe default/);
    expect(screen.queryByTestId('release-badge-update-row')).toBeNull();
  });

  it('shows no update row to a role other than the built-in super admin', async () => {
    h.upgrade = { status: unsupportedStatus };
    h.role = 'soc_manager';
    renderShell();
    await screen.findByTestId('top-bar-breadcrumb');
    fireEvent.click(screen.getByTestId('release-badge'));
    await screen.findByText(/Testing is the fail-safe default/);
    expect(screen.queryByTestId('release-badge-update-row')).toBeNull();
  });

  it.each([
    ['chat', 'Chat'],
    ['inbox', 'Inbox'],
  ] as const)('names the %s page by its own label in the breadcrumb', async (page, label) => {
    renderShell(page);
    const crumb = await screen.findByTestId('top-bar-breadcrumb');
    const leaf = within(crumb).getByText(label);
    expect(leaf).toHaveAttribute('aria-current', 'page');
  });
});
