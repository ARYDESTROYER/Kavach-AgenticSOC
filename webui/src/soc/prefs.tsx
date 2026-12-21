/**
 * PrefsContext: pervasive customization (Round-2 Wave 7).
 *
 * Hydrated once per signed-in session from GET /api/prefs/effective (the merged
 * ORG ← USER cascade). Exposes the user's saved views, terminology overrides, theme
 * mode, and per-table column state, plus the mutators that persist them. The no-auth profile
 * is fully supported: the backend keys everything to the 'default' bucket when no
 * principal is present, so customization works without auth turned on.
 *
 * Theme: this context OWNS the persisted-to-the-backend theme mode and drives the
 * actual `.dark` class via the existing ThemeProvider (theme.tsx). The local
 * localStorage theme remains the pre-hydration default (so the first paint is not
 * jarring); once the effective prefs land, the user's stored mode is applied.
 *
 * SECURITY (#9): every terminology label, saved-view name and filter value is
 * user/operator-influenceable DATA. It is rendered as plain text by the UI and is
 * NEVER interpolated unfenced into an LLM prompt. `t(key)` returns a plain string.
 *
 * SIGNED OUT: the cascade belongs to a session, so it is read only while
 * `useSessionKey()` names one (the sign-in page sends no request), and read again for
 * each person who signs in. When the session ends the context returns to its empty,
 * not-ready value (the colour mode in effect stays) and a reply still in flight from
 * that session is dropped.
 */
import * as React from 'react';
import { api, ApiError } from '@/lib/api';
import type {
  ColumnState,
  EffectivePrefs,
  SavedView,
  Terminology,
  ThemeMode,
} from '@/lib/types';
import { useTheme } from './theme';
import { useSessionKey } from './session-key';
import { applyTransparencyPreference, TRANSPARENCY_PREF_KEY } from '@/design-system/transparency';

/**
 * The built-in default labels `t(key)` falls back to when an org/user terminology
 * override is absent. Keep this small + focused on high-traffic nouns; any key not
 * present here simply returns the caller-supplied fallback (or the key itself).
 */
export const DEFAULT_TERMS: Record<string, string> = {
  case: 'case',
  cases: 'Cases',
  case_plural: 'cases',
  alert: 'alert',
  alerts: 'Alerts',
  source: 'source',
  sources: 'Sources',
  analyst: 'analyst',
};

/** An empty effective-prefs object used before hydration + on failure. */
const EMPTY_EFFECTIVE: EffectivePrefs = {
  terminology: {},
  theme_mode: 'system',
  saved_views: [],
  pinned_view_ids: [],
  tables: {},
  last_list_state: {},
  misc: {},
  org: {
    terminology: {},
    default_theme: 'system',
    default_saved_views: [],
    default_pinned_view_ids: [],
  },
};

export interface PrefsContextValue {
  /** The merged ORG←USER effective prefs (empty until hydrated). */
  prefs: EffectivePrefs;
  /** The caller's + org-shared saved views (the cascade surfaces both). */
  savedViews: SavedView[];
  /** The active terminology override map (org ← user merged). */
  terminology: Terminology;
  /** The effective theme mode (light/dark/system) the user has chosen. */
  themeMode: ThemeMode;
  /** Whether this session's first hydrate has settled (ok or failed); false while signed out. */
  ready: boolean;
  /**
   * Whether this session's cascade was actually READ (Round 16, SPEC §4.4 WP07): `ready`
   * is also true after a failed read that fell back to an empty `misc`, so a consumer that
   * must tell "no value stored" from "could not read" (the What's new marker) waits for
   * `loaded`. False while signed out and after a failed read.
   */
  loaded: boolean;

  /** Set + persist the user's theme mode (applied via ThemeProvider; respects system). */
  setThemeMode: (mode: ThemeMode) => void;
  /**
   * Save the CURRENT list configuration as a named personal view. Returns the
   * created view (or null on failure). The view is appended to `savedViews`.
   */
  saveView: (
    name: string,
    config: { scope?: string; filters?: Record<string, unknown>; sort?: string; columns?: string[] | null },
  ) => Promise<SavedView | null>;
  /** Clone any view (org-shared or personal) into the personal set. */
  cloneView: (id: string) => Promise<SavedView | null>;
  /** Delete a personal saved view. */
  deleteView: (id: string) => Promise<boolean>;
  /**
   * "Apply" a saved view: a thin lookup helper the surfaces call to read a view's
   * stored config; the page maps it onto its own filter state. Returns null if gone.
   */
  applyView: (id: string) => SavedView | null;

  /** The stored column state for a table id (or undefined when none). */
  tableColumns: (tableId: string) => ColumnState | undefined;
  /** Persist a table's column state (show/hide/reorder/width). Empty clears it. */
  updateTableColumns: (tableId: string, state: ColumnState) => Promise<void>;

  /**
   * Terminology helper: the override for `key` (org ← user merged), else `fallback`,
   * else the built-in DEFAULT_TERMS label, else the key itself. Always a plain string.
   */
  t: (key: string, fallback?: string) => string;

  /** Re-fetch the effective cascade (e.g. after an org-terminology admin edit); a no-op signed out. */
  refresh: () => Promise<void>;

  /**
   * Set + persist keys of the user's `misc` bag (a presentation preference such as the
   * chat width). Optimistic: `prefs.misc` holds the new value at once, so a component
   * that mounts later in this session reads it instead of the copy loaded at start, and
   * a later hydrate cannot bring back an older value this session already replaced. The
   * server deep-merges `misc`, so other keys are kept. Best-effort: the local value
   * applies even if the save fails. Resolves `true` once the server saved the patch and
   * `false` when it did not (callers that need to know, such as the What's new marker,
   * keep a local fallback); it never rejects.
   */
  patchMisc: (patch: Record<string, unknown>) => Promise<boolean>;
}

const PrefsContext = React.createContext<PrefsContextValue | null>(null);

export const PrefsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setTheme } = useTheme();
  const sessionKey = useSessionKey();
  const [prefs, setPrefs] = React.useState<EffectivePrefs>(EMPTY_EFFECTIVE);
  // 0: not settled (or signed out); 1: settled without a read (failed, fallen back);
  // 2: the cascade was read. `ready` is 1 or 2, `loaded` only 2 (Round 16 WP07).
  const [stage, setStage] = React.useState<0 | 1 | 2>(0);
  const ready = stage > 0;
  const loaded = stage === 2;
  /** `misc` keys this session wrote (patchMisc): newer than any fetched copy. */
  const sessionMiscRef = React.useRef<Record<string, unknown>>({});
  /** The read session a reply belongs to: null without a session and after unmount. */
  const sessionRef = React.useRef<object | null>(null);

  const applyEffective = React.useCallback(
    (eff: EffectivePrefs) => {
      const fetched: EffectivePrefs = { ...EMPTY_EFFECTIVE, ...eff };
      // A fetch that started before this session's own misc writes landed must not bring
      // the older values back (a hydrate racing a first change, a later refresh()).
      const merged: EffectivePrefs = Object.keys(sessionMiscRef.current).length
        ? { ...fetched, misc: { ...(fetched.misc ?? {}), ...sessionMiscRef.current } }
        : fetched;
      setPrefs(merged);
      // Drive the actual colour mode from the resolved cascade (org default unless
      // the user chose their own). ThemeProvider resolves 'system' against the OS.
      if (merged.theme_mode) setTheme(merged.theme_mode);
      // The user's "Reduce transparency" choice (Round 12): a stored value wins over this
      // device's mirror; an absent one leaves the mirror (and the pre-paint stamp) alone.
      applyTransparencyPreference(merged.misc?.[TRANSPARENCY_PREF_KEY]);
      // The viewer's time zone (Round 19 UIF, D24), stamped on <html> for the formatters
      // outside React (`@/lib/time` `currentViewerZone`, behind `formatTimestamp`). Only
      // "utc" is UTC; anything else is local. Inline, so the entry never loads the module.
      document.documentElement.dataset.viewerZone = merged.misc?.time_zone === 'utc' ? 'utc' : 'local';
    },
    [setTheme],
  );

  const refresh = React.useCallback(async () => {
    const session = sessionRef.current;
    if (!session) return;
    let eff: EffectivePrefs | undefined;
    try {
      eff = await api.prefs.effective();
    } catch {
      // No answer: the fallback below.
    }
    if (sessionRef.current !== session) return;
    if (eff) {
      applyEffective(eff);
    } else {
      // Legacy / unreachable backend (or no body) → fall back to defaults but PRESERVE
      // the resolved `theme_mode` so the Appearance / account-menu picker keeps matching
      // the colour mode ThemeProvider is actually applying (owned by localStorage).
      // Resetting it to EMPTY_EFFECTIVE's 'system' desynced the control from the theme.
      setPrefs((p) => ({ ...EMPTY_EFFECTIVE, theme_mode: p.theme_mode, misc: { ...sessionMiscRef.current } }));
    }
    // This session's cascade has settled: read, or fallen back (then the copy in hand is
    // not a read, so `loaded` turns false again even after an earlier good read).
    setStage(eff ? 2 : 1);
  }, [applyEffective]);

  React.useEffect(() => {
    if (sessionKey === null) return undefined;
    sessionRef.current = {};
    void refresh();
    return () => {
      sessionRef.current = null;
      // The session ended: the next person starts from the empty cascade, not-ready, so
      // nothing waiting for `ready` reads this person's copy. The colour mode stays.
      sessionMiscRef.current = {};
      delete document.documentElement.dataset.viewerZone;
      setPrefs((p) => ({ ...EMPTY_EFFECTIVE, theme_mode: p.theme_mode }));
      setStage(0);
    };
  }, [sessionKey, refresh]);

  const setThemeMode = React.useCallback(
    (mode: ThemeMode) => {
      // Optimistic: apply locally immediately, persist in the background.
      setTheme(mode);
      setPrefs((p) => ({ ...p, theme_mode: mode }));
      void api.prefs.putUser({ theme_mode: mode }).catch(() => {
        /* best-effort: the local apply already happened */
      });
    },
    [setTheme],
  );

  const patchMisc = React.useCallback(async (patch: Record<string, unknown>): Promise<boolean> => {
    if (!patch || typeof patch !== 'object' || !Object.keys(patch).length) return false;
    sessionMiscRef.current = { ...sessionMiscRef.current, ...patch };
    setPrefs((p) => ({ ...p, misc: { ...(p.misc ?? {}), ...patch } }));
    try {
      await api.prefs.putUser({ misc: patch });
      return true;
    } catch {
      // Best-effort: the local apply already happened (also when there is no preferences
      // API at all, an embedding without it).
      return false;
    }
  }, []);

  const saveView = React.useCallback<PrefsContextValue['saveView']>(async (name, config) => {
    try {
      const created = await api.views.create({
        name,
        scope: config.scope ?? 'cases',
        filters: config.filters ?? {},
        sort: config.sort ?? '',
        columns: config.columns ?? null,
      });
      setPrefs((p) => ({ ...p, saved_views: [...p.saved_views, created] }));
      return created;
    } catch {
      return null;
    }
  }, []);

  const cloneView = React.useCallback(async (id: string): Promise<SavedView | null> => {
    try {
      const created = await api.views.clone(id);
      setPrefs((p) => ({ ...p, saved_views: [...p.saved_views, created] }));
      return created;
    } catch {
      return null;
    }
  }, []);

  const deleteView = React.useCallback(async (id: string): Promise<boolean> => {
    try {
      await api.views.remove(id);
      setPrefs((p) => ({
        ...p,
        saved_views: p.saved_views.filter((v) => v.id !== id),
        pinned_view_ids: p.pinned_view_ids.filter((pid) => pid !== id),
      }));
      return true;
    } catch (e) {
      // A 404 (already gone) still reconciles local state: treat it as a successful
      // removal so the caller confirms it (rather than showing a spurious error / nothing).
      if (e instanceof ApiError && e.status === 404) {
        setPrefs((p) => ({
          ...p,
          saved_views: p.saved_views.filter((v) => v.id !== id),
          pinned_view_ids: p.pinned_view_ids.filter((pid) => pid !== id),
        }));
        return true;
      }
      return false;
    }
  }, []);

  const applyView = React.useCallback(
    (id: string): SavedView | null => prefs.saved_views.find((v) => v.id === id) ?? null,
    [prefs.saved_views],
  );

  const tableColumns = React.useCallback(
    (tableId: string): ColumnState | undefined => prefs.tables[tableId],
    [prefs.tables],
  );

  const updateTableColumns = React.useCallback(
    async (tableId: string, state: ColumnState): Promise<void> => {
      // Optimistic local apply so the table re-renders instantly.
      setPrefs((p) => ({ ...p, tables: { ...p.tables, [tableId]: state } }));
      try {
        await api.prefs.tables.put(tableId, state);
      } catch {
        /* best-effort: the local apply already happened */
      }
    },
    [],
  );

  const t = React.useCallback(
    (key: string, fallback?: string): string => {
      const override = prefs.terminology[key];
      if (typeof override === 'string' && override.trim()) return override;
      if (fallback !== undefined) return fallback;
      return DEFAULT_TERMS[key] ?? key;
    },
    [prefs.terminology],
  );

  const value = React.useMemo<PrefsContextValue>(
    () => ({
      prefs,
      savedViews: prefs.saved_views,
      terminology: prefs.terminology,
      themeMode: prefs.theme_mode,
      ready,
      loaded,
      setThemeMode,
      saveView,
      cloneView,
      deleteView,
      applyView,
      tableColumns,
      updateTableColumns,
      t,
      refresh,
      patchMisc,
    }),
    [
      prefs,
      ready,
      loaded,
      setThemeMode,
      saveView,
      cloneView,
      deleteView,
      applyView,
      tableColumns,
      updateTableColumns,
      t,
      refresh,
      patchMisc,
    ],
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
};

/**
 * The customization context, or `null` outside a <PrefsProvider> (a lazy chunk that is
 * also rendered on its own, e.g. the chat workspace in tests, falls back to its local
 * mirror instead of throwing).
 */
export function useOptionalPrefs(): PrefsContextValue | null {
  return React.useContext(PrefsContext);
}

/** Access the customization context. Throws if used outside <PrefsProvider>. */
export function usePrefs(): PrefsContextValue {
  const ctx = React.useContext(PrefsContext);
  if (!ctx) throw new Error('usePrefs must be used within a <PrefsProvider>');
  return ctx;
}

/**
 * Convenience hook for the terminology helper alone (so a component that only needs
 * labels doesn't pull the whole context API surface).
 */
export function useTerm(): (key: string, fallback?: string) => string {
  return usePrefs().t;
}
