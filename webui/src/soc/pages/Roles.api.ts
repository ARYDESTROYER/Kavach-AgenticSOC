/**
 * Co-located API + types for the RBAC Roles admin page (Round 3 / Feature 6).
 *
 * Kept OUT of the shared `lib/api.ts` (parallel-build hygiene): everything the
 * Roles surface needs lives here and rides the low-level `api.get/post/put/del`
 * verbs. The endpoints (all under `/api`) are:
 *   GET    /roles: the role → resource → [actions] matrix + roster.
 *   POST   /roles: create a custom role.
 *   PUT    /roles: update (replace by name) a custom role.
 *   DELETE /roles/{name}: delete a custom role.
 *   POST   /roles/preview: resolve a DRAFT role + diff vs the live matrix.
 *   GET    /roles/simulate: can() outcome for role × resource × action.
 *   GET    /account/permissions: the CALLER's effective grants (drives capability).
 *   PUT    /users/{username}/roles: assign a base role + custom_roles[] to a user.
 *
 * #9: role names / descriptions / grant maps are operator-influenceable; they are
 * returned as PLAIN data and rendered escaped (plain text / CodeBlock): never as
 * HTML and never interpolated into a prompt.
 */
import { api } from '@/lib/api';
import { humanizeToken } from '@/lib/format';
import type { AccountPermissions } from '@/lib/types';

/** A grant/deny map: resource → list of actions (may include the "*" wildcard). */
export type GrantMap = Record<string, string[]>;

/** An operator-defined custom role (mirrors backend `CustomRole`). */
export interface CustomRole {
  name: string;
  description: string;
  inherits: string[];
  grants: GrantMap;
  denies: GrantMap;
}

/** GET /api/roles: the resolved matrix + the built-in role roster. */
export interface RolesMatrixResponse {
  roles: string[];
  default_role: string;
  rbac_enabled: boolean;
  matrix: Record<string, GrantMap>;
  /**
   * Round 19 (UIX SPEC 4.5): the built-in roles whose resolved grants differ from the
   * built-in defaults (an override, the additive resources layer or a deny); never a
   * custom role. The Roles page marks those rows "Modified". Optional: an older backend
   * omits it.
   */
  modified_builtin_roles?: string[];
  /**
   * The RAW operator-defined custom-role definitions (Round-6 #20): the exact
   * `name`/`description`/`inherits`/`grants`/`denies` as stored, so the editor can
   * restore a faithful draft on Edit/Clone. The `matrix` above is the RESOLVED view
   * (inheritance flattened into explicit grants, no description): prefer these raw
   * defs when seeding a draft. Additive + optional (an older backend omits it → the
   * page falls back to `matrix`). #9: names/descriptions/grant maps are rendered
   * escaped, never fed to a prompt.
   */
  custom_roles?: CustomRole[];
}

/** The per-resource action diff a draft would produce vs the current matrix. */
export interface ResourceDiff {
  added: string[];
  removed: string[];
}

/** POST /api/roles/preview: a no-persistence resolution + diff of a draft role. */
export interface RolePreviewResponse {
  name: string;
  /** role → resource → [actions] (this role's resolved row, wildcards intact). */
  resolved: GrantMap;
  /** wildcards exploded into concrete actions (for a literal grant match). */
  effective: GrantMap;
  /** resource → {added, removed} vs the current matrix. */
  diff: Record<string, ResourceDiff>;
  is_new: boolean;
}

/** GET /api/roles/simulate: a single can() spot-check. */
export interface SimulateResponse {
  role: string;
  resource: string;
  action: string;
  allowed: boolean;
  actions: string[];
  known_resource: boolean;
  /** The resource the server evaluated when `resource` is the retired `playbooks`
   *  alias (`runbooks`); null otherwise (Round 14 SPEC §3.7). */
  alias_of?: string | null;
  role_exists: boolean;
}

/** GET /api/account/permissions: the caller's effective grants (one shared declaration). */
export type { AccountPermissions };

/** A draft submitted to create/update/preview a custom role. */
export interface CustomRoleBody {
  name: string;
  description?: string;
  inherits?: string[];
  grants?: GrantMap;
  denies?: GrantMap;
}

export const rolesApi = {
  matrix: () => api.get<RolesMatrixResponse>('roles'),
  create: (body: CustomRoleBody) =>
    api.post<{ ok: boolean; role: CustomRole }>('roles', body),
  update: (body: CustomRoleBody) =>
    api.put<{ ok: boolean; role: CustomRole }>('roles', body),
  remove: (name: string) =>
    api.del<{ ok: boolean }>(`roles/${encodeURIComponent(name)}`),
  preview: (body: CustomRoleBody) =>
    api.post<RolePreviewResponse>('roles/preview', body),
  simulate: (role: string, resource: string, action: string) =>
    api.get<SimulateResponse>('roles/simulate', { role, resource, action }),
  // The same read, and the same declared shape, as the Console's permission checks
  // (`api.account.permissions` in `soc/auth.tsx`).
  accountPermissions: () => api.get<AccountPermissions>('account/permissions'),
  assignUserRoles: (
    username: string,
    body: { role?: string; custom_roles?: string[] },
  ) =>
    api.put<{ ok: boolean; user: unknown; custom_roles: string[] }>(
      `users/${encodeURIComponent(username)}/roles`,
      body,
    ),
};

/**
 * The canonical resource → actions vocabulary (mirrors backend
 * `rbac/policy.RESOURCES`). The matrix editor builds its grid from THIS so a column
 * appears for every action a resource supports even when no role grants it yet. The
 * server is authoritative: an unknown resource/action submitted in a draft is
 * dropped leniently: but keeping this in sync gives the editor a complete grid.
 * (Round-11 drift fix: `runbooks`, `system_updates`, and `rules` had been added to
 * the backend vocabulary but were missing from this mirror, so the editor grid and
 * the role-permission summary never showed them.) Round 14 (SPEC §3.7): the retired
 * `playbooks` resource is gone, `runbooks` gains `run` and `publish`, and `audit`
 * gains `export`. Round 15 (SPEC D3.2): `team` with `view` (the Team activity page).
 */
export const RESOURCE_ACTIONS: Record<string, string[]> = {
  cases: ['read', 'write', 'close', 'assign', 'comment', 'reinvestigate'],
  sources: ['read', 'manage'],
  settings: ['read', 'manage'],
  users: ['manage'],
  proposals: ['read', 'approve'],
  runbooks: ['read', 'run', 'manage', 'publish'],
  rag: ['read', 'manage'],
  memory: ['read', 'manage'],
  cost: ['view'],
  data_export: ['export'],
  system_updates: ['read', 'apply', 'rollback'],
  audit: ['view', 'export'],
  metrics: ['view'],
  team: ['view'],
  hunts: ['read', 'run', 'manage'],
  notifications: ['read', 'manage'],
  branding: ['read', 'manage'],
  sessions: ['read', 'manage'],
  demo: ['read', 'manage'],
  terminology: ['read', 'manage'],
  automation: ['read', 'manage'],
  roles: ['read', 'manage'],
  models: ['read', 'manage'],
  enrichment: ['read', 'manage'],
  inapp: ['read', 'manage'],
  rules: ['read', 'manage'],
};

/** Stable, readable ordering of resources for the editor grid + matrix viewer. */
export const RESOURCE_ORDER: string[] = Object.keys(RESOURCE_ACTIONS);

/**
 * The display names of the resources whose wire id does not read as words (Round 16
 * B57). The ids stay the values everywhere; only the visible name changes.
 */
export const RESOURCE_LABELS: Readonly<Record<string, string>> = {
  rag: 'Knowledge corpus',
  inapp: 'In-app notifications',
  data_export: 'Data export',
  system_updates: 'System updates',
};

/** The visible name of a permission resource, for every list of resources. */
export function resourceLabel(resource: string): string {
  return Object.prototype.hasOwnProperty.call(RESOURCE_LABELS, resource)
    ? RESOURCE_LABELS[resource]
    : humanizeToken(resource);
}

/** The retired resource the server still accepts as an alias of `runbooks`. */
export const RETIRED_RUNBOOK_RESOURCE = 'playbooks';
const RETIRED_RUNBOOK_ACTIONS: Record<string, string[]> = {
  read: ['read'],
  run: ['run'],
  manage: ['manage', 'publish'],
  '*': ['*'],
};

/**
 * A stored grant or deny map with the retired `playbooks` key folded into
 * `runbooks` and removed, read exactly as the server reads a current body
 * (`policy.normalise_grants`): a `runbooks` entry that is present wins and the stale
 * key adds nothing; without one, the alias actions become the `runbooks` entry.
 * The matrix editor has no `playbooks` row, so a key left in a draft would be
 * invisible, and once an administrator cleared every `runbooks` cell the server
 * would read the hidden key as a `runbooks` grant (or deny) again. Pure: returns a
 * new map.
 */
export function foldRetiredRunbookAlias(map: GrantMap): GrantMap {
  const out: GrantMap = {};
  for (const [res, acts] of Object.entries(map)) {
    if (res !== RETIRED_RUNBOOK_RESOURCE) out[res] = [...acts];
  }
  const legacy = map[RETIRED_RUNBOOK_RESOURCE];
  if (!legacy || out.runbooks) return out;
  const mapped: string[] = [];
  for (const action of legacy) {
    for (const next of RETIRED_RUNBOOK_ACTIONS[action] ?? []) {
      if (!mapped.includes(next)) mapped.push(next);
    }
  }
  if (mapped.length) out.runbooks = mapped.includes('*') ? ['*'] : mapped;
  return out;
}

/**
 * Human-readable labels for the six built-in roles (UI copy; falls back to raw). The
 * ONE label map: the Users page, the Roles page and the session policy all read it.
 * Display only: the role ids stay as stored.
 */
export const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super admin',
  soc_manager: 'SOC manager',
  analyst_tier2: 'Analyst Tier 2',
  analyst_tier1: 'Analyst Tier 1',
  responder: 'Responder',
  auditor: 'Auditor',
};

/**
 * What each built-in role can do by default (Round 19 UIX 5.12), written against the
 * default matrix (`rbac/policy.py` DEFAULT_MATRIX) and shown as "By default: ...". A role
 * an operator changed is marked Modified (`modified_builtin_roles` on GET /api/roles).
 */
export const ROLE_DESCRIPTIONS: Record<string, string> = {
  super_admin: 'every permission, including people, roles and the role-based access switch.',
  soc_manager: "every case, source, setting, runbook and approval, plus people, the audit log and the team's work.",
  analyst_tier2: 'works and closes cases, reinvestigates, and runs runbooks.',
  analyst_tier1: 'works cases and runs runbooks; cannot close a case.',
  responder: 'works cases, runs runbooks and approves proposed changes; cannot close a case.',
  auditor: "reads cases, sources, settings, the audit log and the team's work, and exports the audit log; changes nothing.",
};

/** A built-in role's default description as the roster shows it ("By default: ..."). */
export function roleDefaultDescription(role: string): string {
  const sentence = ROLE_DESCRIPTIONS[role];
  return sentence ? `By default: ${sentence}` : '';
}

/** The six immutable built-in role names. */
export const BUILTIN_ROLES = new Set(Object.keys(ROLE_LABELS));

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}
