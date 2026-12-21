/**
 * Roles and permissions, Round 14 page grammar (SPEC §4.9.4 and §4.9.6; ui-audit SE1,
 * Y2, Y9, Y10): a plain header (title and help only) with "New custom role" and Refresh in
 * its actions, the role-based access switch panel first (Round 15; it replaced the
 * live-condition callout), the caller's access as one
 * plain line, row actions neutral at rest (one in view, the rest in a menu, Delete last),
 * the roles table in a "Roles" group on the tinted panel (C9 option A, the access line
 * as its caption), and the permission check as a Settings group. The A8c permission
 * mirror is untouched. In this full-width section the check's selects and Check button
 * take a form row's width, like the result row under them (FX6s), so both end on one edge
 * while the roles table keeps the panel's width.
 *
 * Auth is off, so the roles:manage ProtectedRoute is transparent and `useCan` allows.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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
    api: {
      auth: { me: ok({ authenticated: false, auth_enabled: false, user: null }) },
      get: apiGetMock,
    },
  };
});

import { AuthProvider } from '../auth';
import { RouterProvider } from '../router';
import { TooltipProvider } from '@/ui/tooltip';
import { SETTINGS_ROW_CONTENT_MAX_WIDTH } from '@/soc/components/SettingsGrid';
import Roles from '../pages/Roles';

const MATRIX = {
  roles: ['super_admin', 'analyst_tier1'],
  default_role: 'analyst_tier1',
  matrix: {
    super_admin: { '*': ['*'] },
    analyst_tier1: { cases: ['read'] },
    tier1_plus: { cases: ['read', 'comment'], audit: ['view'] },
  },
};

function permissions(rbac_enabled: boolean) {
  return {
    authenticated: true,
    role: 'soc_manager',
    custom_roles: ['tier1_plus'],
    rbac_enabled,
    permissions: { cases: ['read'], audit: ['view'] },
  };
}

/** GET /api/rbac (Round 15): the switch panel at the top of the section. */
function rbacStatus(enabled: boolean) {
  return {
    enabled,
    auth_enabled: true,
    can_change: false,
    blockers: ['not_super_admin'],
    caller_role: 'soc_manager',
    super_admin_count: 1,
    role_counts: null,
  };
}

function renderRoles() {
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

describe('Roles page (Round 14 grammar)', () => {
  beforeEach(() => {
    apiGetMock.mockReset();
  });

  it('has a plain header with its actions, the access line, and neutral row actions', async () => {
    apiGetMock.mockImplementation((path: string) =>
      Promise.resolve(path === 'roles' ? MATRIX : path === 'rbac' ? rbacStatus(true) : permissions(true)),
    );
    renderRoles();
    await screen.findByText('tier1_plus');

    expect(screen.getByRole('heading', { name: 'Roles & permissions', level: 1 })).toBeInTheDocument();
    expect(screen.queryByText('Administration')).toBeNull();
    expect(screen.getByRole('button', { name: 'New custom role' })).toBeInTheDocument();
    // Round 19 (UIX 5.12): one primary beside an icon refresh.
    expect(screen.getByRole('button', { name: 'Refresh roles' })).toHaveAttribute('data-refresh-display', 'icon');
    // The caller's access is one plain line, not an info callout.
    expect(screen.getByTestId('roles-capability')).toHaveTextContent(
      'with 1 custom role, holding 2 resource grants. You can create, edit and delete custom roles.',
    );
    expect(document.querySelector('[data-callout]')).toBeNull();

    // The table sits in the "Roles" group, bleeding to the edge of its panel, and the
    // access line is that group's caption.
    const group = screen.getByRole('group', { name: 'Roles' });
    expect(group).toHaveAttribute('data-settings-group');
    expect(within(group).getByTestId('roles-capability')).toBeInTheDocument();
    const table = within(group).getByRole('table', { name: 'RBAC roles' });
    expect(table.closest('[data-surface]')).toHaveAttribute('data-surface', 'panel');
    expect(table.closest('[data-settings-panel]')).not.toBeNull();
    // Declared column widths: one-line cells, and a narrow screen scrolls sideways.
    expect(table).toHaveClass('table-fixed');

    // A built-in role offers Clone only; a custom role Edit in view and Delete last in
    // the menu, every action neutral at rest.
    const builtin = screen.getByText('Analyst Tier 1').closest('tr') as HTMLElement;
    expect(within(builtin).getByRole('button', { name: 'Clone analyst_tier1' })).toBeInTheDocument();
    expect(within(builtin).queryByRole('button', { name: /More actions/ })).toBeNull();
    expect(within(builtin).getByText('Built-in')).toBeInTheDocument();

    const custom = screen.getByText('tier1_plus').closest('tr') as HTMLElement;
    const edit = within(custom).getByRole('button', { name: 'Edit tier1_plus' });
    expect(edit.className.split(/\s+/)).not.toContain('text-critical');
    fireEvent.keyDown(within(custom).getByRole('button', { name: 'More actions for tier1_plus' }), { key: 'ArrowDown' });
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem').map((i) => i.textContent);
    expect(items).toEqual(['Clone tier1_plus', 'Delete tier1_plus']);
  });

  it('states that RBAC is off in the switch panel, which replaced the callout (Round 15)', async () => {
    apiGetMock.mockImplementation((path: string) =>
      Promise.resolve(path === 'roles' ? MATRIX : path === 'rbac' ? rbacStatus(false) : permissions(false)),
    );
    renderRoles();
    await screen.findByText('tier1_plus');
    // The "Role-based access" group sits first and states the condition as it is.
    const panel = await screen.findByRole('group', { name: 'Role-based access' });
    await waitFor(() =>
      expect(within(panel).getByText('Off: every signed-in account is treated as Super admin')).toBeInTheDocument(),
    );
    const groups = screen.getAllByRole('group').filter((g) => g.hasAttribute('data-settings-group'));
    expect(groups[0]).toBe(panel);
    // No callout, and no "there is no switch" wording anywhere.
    expect(document.querySelector('[data-callout]')).toBeNull();
    expect(document.body).not.toHaveTextContent(/no switch/i);
    expect(screen.queryByTestId('roles-capability')).toBeNull();
    // Without RBAC the group caption says how custom roles start instead.
    expect(within(screen.getByRole('group', { name: 'Roles' })).getByText(
      'Built-in roles are fixed. Clone one to start a custom role.',
    )).toBeInTheDocument();
  });

  it('runs the permission check from a Settings group', async () => {
    apiGetMock.mockImplementation((path: string) =>
      Promise.resolve(path === 'roles' ? MATRIX : path === 'rbac' ? rbacStatus(true) : permissions(true)),
    );
    renderRoles();
    await screen.findByText('tier1_plus');
    expect(screen.getByRole('heading', { name: 'Permission check', level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Role to simulate' })).toHaveTextContent('Choose a role');
    // The Check button keeps its own width beside the three selects from 640px.
    const check = screen.getByRole('button', { name: 'Check' });
    expect(check.className).toContain('sm:w-auto');
  });

  it('ends the check form and its result on one edge in the full-width section (FX6s)', async () => {
    apiGetMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === 'rbac'
          ? rbacStatus(true)
          : path === 'roles'
          ? MATRIX
          : path === 'roles/simulate'
            ? {
                role: 'super_admin',
                resource: 'cases',
                action: 'read',
                allowed: true,
                actions: ['*'],
                known_resource: true,
                role_exists: true,
              }
            : permissions(true),
      ),
    );
    // Spies that pass through: anything else still reaches stderr for the strict gate.
    const warnSpy = vi.spyOn(console, 'warn');
    const errorSpy = vi.spyOn(console, 'error');
    try {
      renderRoles();
      await screen.findByText('tier1_plus');
      const cap = SETTINGS_ROW_CONTENT_MAX_WIDTH.split(' ');
      const contentBox = (el: HTMLElement) => el.closest<HTMLElement>('[data-setting-row-content]');

      // The three selects and Check share one content box at a form row's width ...
      const form = contentBox(screen.getByRole('combobox', { name: 'Role to simulate' }));
      expect(form).not.toBeNull();
      expect(form!.className.split(/\s+/)).toEqual(expect.arrayContaining(cap));
      const check = screen.getByRole('button', { name: 'Check' });
      expect(form).toContainElement(check);
      // ... while the row itself, its inset and the panel's hairline, still spans the panel.
      const row = form!.closest<HTMLElement>('[data-setting-row="block"]');
      expect(row).not.toBeNull();
      expect(row!.className).not.toMatch(/max-w-/);
      // The roles table keeps the panel's full width.
      for (const table of screen.getAllByRole('table')) expect(contentBox(table)).toBeNull();

      // The result row under the form carries the same cap, so its badge ends where Check ends.
      await userEvent.click(screen.getByRole('combobox', { name: 'Role to simulate' }));
      await userEvent.click(await screen.findByRole('option', { name: 'Super admin' }));
      await userEvent.click(check);
      const badge = await screen.findByText('Allowed');
      const result = contentBox(badge);
      expect(result).not.toBeNull();
      expect(result).not.toBe(form);
      expect(result!.className.split(/\s+/)).toEqual(expect.arrayContaining(cap));

      // Choosing a role keeps the role Select controlled (an empty value is its placeholder).
      const emitted = [...warnSpy.mock.calls, ...errorSpy.mock.calls].flat().map(String).join('\n');
      expect(emitted).not.toContain('uncontrolled to controlled');
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
