/**
 * Roles, Round 19 (UIX SPEC 5.12, sweep 28): each built-in role says what it can do by
 * default ("By default: ..."), checked against the default matrix the server ships
 * (`docs/research/2026-12-round19/ui/samples/roles-default.json`, which the backend test
 * pins to `DEFAULT_MATRIX`), and a built-in role whose grants were changed reads Modified.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';

const { apiGetMock } = vi.hoisted(() => ({ apiGetMock: vi.fn() }));

vi.mock('@/lib/api', () => {
  const ok = (value: unknown) => vi.fn().mockResolvedValue(value);
  class ApiError extends Error {
    status?: number;
  }
  return {
    ApiError,
    setUnauthorizedHandler: vi.fn(),
    setReauthHandler: vi.fn(),
    api: { auth: { me: ok({ authenticated: false, auth_enabled: false, user: null }) }, get: apiGetMock },
  };
});

import { AuthProvider } from '../../auth';
import { RouterProvider } from '../../router';
import { TooltipProvider } from '@/ui/tooltip';
import Roles from '../Roles';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, roleDefaultDescription } from '../Roles.api';

const SAMPLE = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../docs/research/2026-12-round19/ui/samples/roles-default.json'), 'utf8'),
) as { matrix: Record<string, Record<string, string[]>> };
const grants = (role: string, resource: string) => SAMPLE.matrix[role]?.[resource] ?? [];

const PERMISSIONS = { authenticated: true, role: 'soc_manager', custom_roles: [], rbac_enabled: true, permissions: {} };
const RBAC = {
  enabled: true,
  auth_enabled: true,
  can_change: false,
  blockers: ['not_super_admin'],
  caller_role: 'soc_manager',
  super_admin_count: 1,
  role_counts: null,
};

function renderRoles(modified: string[]) {
  apiGetMock.mockImplementation((p: string) =>
    Promise.resolve(
      p === 'roles'
        ? { roles: Object.keys(ROLE_LABELS), default_role: 'analyst_tier1', matrix: SAMPLE.matrix, modified_builtin_roles: modified }
        : p === 'rbac'
          ? RBAC
          : PERMISSIONS,
    ),
  );
  return render(
    <TooltipProvider>
      <AuthProvider>
        <RouterProvider>
          <Roles />
        </RouterProvider>
      </AuthProvider>
    </TooltipProvider>,
  );
}

beforeEach(() => apiGetMock.mockReset());

/**
 * I57: the roles table draws its loading rows before the roles read lands, so a case that
 * reads the rows waits until no loading row is left rather than reading the first table drawn.
 */
async function loadedRoles(): Promise<HTMLElement> {
  return waitFor(() => {
    const table = screen.getByRole('table', { name: 'RBAC roles' });
    expect(table.querySelector('[data-loading-row]')).toBeNull();
    return table;
  });
}

describe('the built-in role sentences agree with the default matrix', () => {
  it('has a sentence for each of the six built-in roles', () => {
    expect(Object.keys(ROLE_DESCRIPTIONS).sort()).toEqual(Object.keys(ROLE_LABELS).sort());
    expect(roleDefaultDescription('auditor')).toMatch(/^By default: reads cases/);
    expect(roleDefaultDescription('tier1_plus')).toBe('');
  });

  it('says tier 1 and the responder cannot close a case, and tier 2 can', () => {
    expect(grants('analyst_tier1', 'cases')).not.toContain('close');
    expect(grants('responder', 'cases')).not.toContain('close');
    expect(grants('analyst_tier2', 'cases')).toContain('close');
    expect(ROLE_DESCRIPTIONS.analyst_tier1).toContain('cannot close a case');
    expect(ROLE_DESCRIPTIONS.responder).toContain('cannot close a case');
    expect(ROLE_DESCRIPTIONS.analyst_tier2).toContain('closes cases');
  });

  it('says the responder approves proposed changes, and tier 1 does not', () => {
    expect(grants('responder', 'proposals')).toEqual(expect.arrayContaining(['approve']));
    expect(grants('analyst_tier1', 'proposals')).not.toContain('approve');
  });

  it('says the auditor changes nothing: read, view and audit export only', () => {
    const actions = new Set(Object.values(SAMPLE.matrix.auditor).flat());
    for (const action of actions) expect(['read', 'view', 'export']).toContain(action);
    expect(grants('auditor', 'audit')).toContain('export');
    expect(ROLE_DESCRIPTIONS.auditor).toContain('changes nothing');
  });
});

describe('the Roles roster', () => {
  it('shows "By default: ..." on each built-in row and Modified only for a changed role', async () => {
    renderRoles(['analyst_tier1']);
    const table = await loadedRoles();
    for (const [role, label] of Object.entries(ROLE_LABELS)) {
      const row = within(table).getByText(label).closest('tr') as HTMLElement;
      expect(row).toHaveTextContent(`By default: ${ROLE_DESCRIPTIONS[role]}`);
      expect(row.textContent).not.toContain('Platform-defined role');
    }
    const tier1 = within(table).getByText('Analyst Tier 1').closest('tr') as HTMLElement;
    expect(within(tier1).getByTestId('role-modified-analyst_tier1')).toHaveTextContent('Modified');
    expect(within(tier1).getByRole('button', { name: 'About Analyst Tier 1 being modified' })).toBeInTheDocument();
    expect(screen.queryByTestId('role-modified-responder')).toBeNull();
    expect(screen.getAllByText('Modified')).toHaveLength(1);
  });

  it('shows no Modified mark on a fresh install', async () => {
    renderRoles([]);
    await loadedRoles();
    expect(screen.queryByText('Modified')).toBeNull();
  });
});
