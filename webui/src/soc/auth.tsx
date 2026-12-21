/**
 * Auth + RBAC React context for the SOC console (Wave 1).
 *
 * Loads GET /api/auth/me (session + role) and GET /api/account/permissions (the
 * signed-in person's effective grants) once on mount and on every `refresh()`, and
 * exposes a `hasPermission(resource, action)` helper the whole app uses to gate nav,
 * routes and actions.
 *
 * The grants come from the server's own resolver, the one every API gate uses: the
 * base role together with every custom role assigned to the person, each with its
 * denies applied (Round 14 FX7e). The Console never works out access from the role
 * matrix itself, so a custom role that grants `runbooks:publish` shows its controls
 * and one whose deny removes `runbooks:run` hides them, exactly as the API decides.
 *
 * Back-compat is preserved end-to-end:
 *   - auth DISABLED                → `authEnabled=false`, hasPermission() === true.
 *   - auth ON but RBAC disabled    → the server reports `rbac_enabled=false` and
 *                                    every action, so we short-circuit to allow.
 *   - auth ON + RBAC ON            → hasPermission consults the effective grants.
 *
 * The provider also owns the login/logout transitions so App.tsx can stay thin.
 */
import * as React from 'react';
import { api, setUnauthorizedHandler } from '@/lib/api';
import { notifySignedOut } from '@/lib/session-events';
import type { AccountPermissions, AuthMe, SessionEndReason, UserRole } from '@/lib/types';

// Remember-me device helpers live in a lazy chunk (this provider is first-paint code).
const loadRememberDevice = () => import('@/soc/components/auth/rememberMe');

/**
 * Why the previous session ended, as reported by the registry-aware
 * GET /api/auth/me (Round 12). The sign-in page turns it into a calm notice that
 * never states how long the session lasted (Round 14 SPEC §4.1), so the server's
 * `lifetime_seconds` is not carried here.
 */
export interface SessionEnded {
  reason: SessionEndReason;
  /** Whether the ended session had been remembered. */
  remembered?: boolean;
}

export interface AuthContextValue {
  /** Whether the backend has auth enforcement turned on. */
  authEnabled: boolean;
  /** Whether RBAC is enforced (false → every authenticated user is super_admin). */
  rbacEnabled: boolean;
  /** True when allowed to use the console (auth off, or a valid session). */
  isAuthenticated: boolean;
  /** The signed-in username (or null when auth is off / unauthenticated). */
  username: string | null;
  /** The signed-in user's role (or null). */
  role: UserRole | string | null;
  /** Whether the current user must change their password before continuing. */
  mustChangePassword: boolean;
  /**
   * Whether the signed-in account has two-factor sign-in turned on (Round 17): a fresh
   * sign-in then asks for its code too. Optional so older test doubles stay valid.
   */
  mfaEnabled?: boolean;
  /** How many digits the account's authenticator code has (`/auth/me` `mfa_digits`). */
  mfaDigits?: number;
  /** Whether the initial sign-in and grants load is still in flight. */
  loading: boolean;
  /**
   * True when the LAST GET /api/auth/me call FAILED (network / 5xx), as opposed to a
   * clean "auth disabled" 200. Distinguishes "could not reach the backend" from
   * "auth is off" so the shell doesn't fail OPEN into a broken console. Cleared on a
   * successful `refresh()`.
   */
  loadError: boolean;
  /**
   * Set when the server reported that the last session ended (revoked, idle,
   * absolute, signed out everywhere). Null while signed in or after a deliberate
   * sign-out. Optional so older test doubles of this context stay valid.
   */
  sessionEnded?: SessionEnded | null;
  /** Re-fetch /api/auth/me (+ the effective grants); call after login / password change. */
  refresh: () => Promise<AuthMe | null>;
  /** Log out (best-effort) and reset the session to unauthenticated. */
  logout: () => Promise<void>;
  /**
   * Whether the current principal may perform `action` on `resource`.
   * Returns true when auth is off OR rbac is genuinely off (back-compat). When rbac
   * is on it consults the effective grants from GET /api/account/permissions
   * (deny-by-default for anything not listed). If that read FAILED for an
   * authenticated principal it is deny-by-default (super_admin excepted), never
   * allow-all, so a transient fetch failure can't surface admin controls to a
   * low-privilege user.
   */
  hasPermission: (resource: string, action: string) => boolean;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

/** resource → the actions held on it (GET /api/account/permissions). */
type Grants = Record<string, string[]>;
const NO_GRANTS: Grants = {};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [me, setMe] = React.useState<AuthMe | null>(null);
  const [grants, setGrants] = React.useState<Grants>(NO_GRANTS);
  const [rbacEnabled, setRbacEnabled] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  // GET /api/auth/me could not be reached (network / 5xx) — NOT the clean auth-off 200.
  const [loadError, setLoadError] = React.useState(false);
  // The effective grants failed to load for an authenticated principal: force
  // deny-by-default in hasPermission (rather than the allow-all that
  // `rbacEnabled=false` means when RBAC is genuinely off).
  const [grantsError, setGrantsError] = React.useState(false);

  const refresh = React.useCallback(async (): Promise<AuthMe | null> => {
    let next: AuthMe | null = null;
    let meFailed = false;
    try {
      next = await api.auth.me();
    } catch {
      meFailed = true;
    }
    // Only read the grants for an authenticated principal (the route requires a
    // session); when auth is off, allow-all makes them unnecessary. They are read
    // BEFORE anything is published: a session shown without its grants would read
    // the signed-out empty map as "RBAC off" and allow every action until they land.
    let access: AccountPermissions | undefined;
    let grantsFailed = false;
    if (next?.authenticated && next.auth_enabled) {
      try {
        access = await api.account.permissions();
      } catch {
        grantsFailed = true;
      }
    }
    // One render publishes the session and its grants together (React batches these).
    // The server reports why a session ended ONCE (it clears the cookie at the same
    // time), and other 401s can trigger more /auth/me calls right after. Keep that
    // reason until someone signs in again or signs out on purpose.
    setMe((prev) =>
      next && !next.authenticated && !next.reason && prev?.reason && !prev.authenticated
        ? { ...next, reason: prev.reason, remembered: prev.remembered }
        : next,
    );
    setLoadError(meFailed);
    setGrants(access?.permissions ?? NO_GRANTS);
    setRbacEnabled(Boolean(access?.rbac_enabled));
    setGrantsError(grantsFailed);
    return next;
  }, []);

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      await refresh();
      if (alive) setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [refresh]);

  // A single sign-on round trip lands back on the console; when the server could
  // not remember that sign-in it says why in a closed-vocabulary query parameter.
  // Explain it once, then remove it from the address bar.
  React.useEffect(() => {
    if (window.location.search.includes('remember_refused=')) {
      void loadRememberDevice().then((m) => m.explainRememberRefusedParam(), () => undefined);
    }
  }, []);

  const logout = React.useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      /* drop to unauthenticated regardless */
    }
    // A deliberate sign-out is not an expiry: the sign-in page must not later say
    // the session ended on its own.
    void loadRememberDevice().then((m) => m.clearRememberedSessionEnd(), () => undefined);
    setMe((prev) => (prev ? { auth_enabled: prev.auth_enabled, authenticated: false, user: null } : prev));
    setGrants(NO_GRANTS);
    setRbacEnabled(false);
    setGrantsError(false);
  }, []);

  const authEnabled = Boolean(me?.auth_enabled);
  const isAuthenticated = !authEnabled || Boolean(me?.authenticated);
  const endedReason = authEnabled && !me?.authenticated ? me?.reason : undefined;
  const sessionEnded = React.useMemo<SessionEnded | null>(
    () => (endedReason ? { reason: endedReason, remembered: me?.remembered } : null),
    [endedReason, me?.remembered],
  );
  const role = me?.user?.role ?? null;
  const username = me?.user?.username ?? null;
  const mustChangePassword = Boolean(me?.user?.must_change_password);
  const mfaEnabled = Boolean(me?.user?.mfa_enabled);
  const mfaDigits = me?.user?.mfa_digits;

  // Who is signed in to this tab (null: nobody, or auth is off). When that person leaves
  // (a sign-out, an ended session, another person in this browser) the lazy modules that
  // remember things for them (the Analytics range) forget it (`lib/session-events.ts`).
  const signedInAs = authEnabled && me?.authenticated ? (username ?? '') : null;
  const signedInAsRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    const previous = signedInAsRef.current;
    signedInAsRef.current = signedInAs;
    if (previous !== null && previous !== signedInAs) notifySignedOut();
  }, [signedInAs]);

  const hasPermission = React.useCallback(
    (resource: string, action: string): boolean => {
      // Auth off → everything allowed (mirrors the backend gate).
      if (!authEnabled) return true;
      // super_admin always has every grant (it also holds everything backend-side).
      if (role === 'super_admin') return true;
      // The grants failed to load → deny-by-default (never allow-all on an error), so
      // a transient fetch failure can't surface admin controls to a lesser role.
      if (grantsError) return false;
      // rbac GENUINELY off (a clean response) → allow-all (back-compat).
      if (!rbacEnabled) return true;
      // The server's own answer: concrete actions only, so no wildcard rule here.
      return Boolean(grants[resource]?.includes(action));
    },
    [authEnabled, rbacEnabled, grantsError, role, grants],
  );

  const value = React.useMemo<AuthContextValue>(
    () => ({
      authEnabled,
      rbacEnabled,
      isAuthenticated,
      username,
      role,
      mustChangePassword,
      mfaEnabled,
      mfaDigits,
      loading,
      loadError,
      sessionEnded,
      refresh,
      logout,
      hasPermission,
    }),
    [
      authEnabled,
      rbacEnabled,
      isAuthenticated,
      username,
      role,
      mustChangePassword,
      mfaEnabled,
      mfaDigits,
      loading,
      loadError,
      sessionEnded,
      refresh,
      logout,
      hasPermission,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

/** Access the auth/RBAC context. Throws if used outside <AuthProvider>. */
export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an <AuthProvider>');
  return ctx;
}

/**
 * The auth context when one is mounted, else null. For surfaces (the sign-in page)
 * that also render standalone in tests and must not throw without a provider.
 */
export function useOptionalAuth(): AuthContextValue | null {
  return React.useContext(AuthContext);
}

/** Register / clear the global 401 handler so a lapsed session bounces to login. */
export function useUnauthorizedRedirect(onUnauthorized: () => void, active: boolean): void {
  React.useEffect(() => {
    if (!active) {
      setUnauthorizedHandler(null);
      return undefined;
    }
    setUnauthorizedHandler(onUnauthorized);
    return () => setUnauthorizedHandler(null);
  }, [onUnauthorized, active]);
}
