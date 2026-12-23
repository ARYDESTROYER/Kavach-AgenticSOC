/**
 * Settings: the full Preferences console, driven by a data-driven section registry.
 *
 * Round-5 Sett-A: the former 2673-line god-file was decomposed into a single-source
 * section registry (`settings/settings-sections.ts`) + one extracted renderer per
 * section under `settings/*`. This page:
 *   - loads GET /api/settings (`prefs` + `configured` + `read_only`) + GET /api/models;
 *   - buffers an editable `prefs` draft against the last saved snapshot;
 *   - lights a per-section "modified" dot from the DERIVED `SECTION_KEYS` map;
 *   - saves via PUT /api/settings sending ONLY the changed top-level keys (a minimal
 *     deep-merge-safe patch, never a full-doc replace, so a sibling block is never wiped);
 *   - pushes write-only secret keys separately via the dedicated secrets route (the
 *     console only ever sees whether a key is configured: a boolean, never a value).
 *
 * Round 14 (SPEC §4.9.6, operator choice C9 option A, "grouped panels"): the page header
 * is the title and a help tip, nothing else at rest. The rail lists the groups in 13px
 * sentence case with no counts and ends with "Re-run setup wizard". There is no context
 * line above a section: the section's own title row (`SettingsSection`) carries its name,
 * help tip and "Ask about this", from the `SettingsSectionContext` this page provides,
 * and the unsaved state is the rail's dot plus the save bar, capped to the section's
 * width. The write-only footer note shows only on sections that hold preferences or
 * secrets.
 *
 * Saving needs `settings:manage` (the server's gate on PUT /api/settings). A viewer
 * without it can open every section the rail shows them, but on a section whose changes
 * go through this page's save a warning says so and Save stays off, the same treatment as
 * the settings lock, so an edit never ends in a refused save.
 *
 * Security: every preference value here is operator-entered (trusted); the only
 * displayed externally-derived values are model ids (plain text). No secrets are shown.
 */
import * as React from 'react';
import { ChevronDown, Lock, Menu, Search, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import type {
  ConfiguredStatus,
  ModelsResponse,
  Preferences,
} from '@/lib/types';
import { cn } from '@/lib/cn';

import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/ui/sheet';
import { Callout } from '@/design-system';

import { PageHeader } from '@/soc/components/PageHeader';
import { useDemo } from '@/soc/demo';
import { settingsTopic } from '@/soc/components/ask-topics';
import { PageContainer } from '@/soc/components/PageContainer';
import { LoadError } from '@/soc/components/LoadError';
import { Can, Unauthorized } from '@/soc/components/Can';
import { SETTINGS_FORM_MAX_WIDTH, StickySaveBar } from '@/soc/components/SettingsGrid';
import {
  changedKeys as computeChangedKeys,
  changedPatch,
  changedValueCount,
  sectionIsDirty,
} from '@/soc/pages/settings-dirty';
import {
  SECTION_BY_ID,
  SECTION_GROUPS,
  SECTION_KEYS,
  FULL_WIDTH_SECTIONS,
  isSectionId,
  sectionMatchesQuery,
  matchedAnchorsForSection,
  type SectionId,
  type SectionRenderContext,
  type SettingsSectionDef,
} from '@/soc/pages/settings/settings-sections';
import { errMsg, SettingsSectionContext } from '@/soc/pages/settings/primitives';
import { HealthSettingsSection } from '@/soc/pages/settings/health';
import { useNavigate, useNavigationBlocker, settingsSectionHash } from '@/soc/router';
import { useAuth } from '@/soc/auth';
import { GRANTS_UNKNOWN_TITLE, GrantsUnknownNotice, usePageGrants } from './PageAccess';
import { usePrefersReducedMotion } from '@/soc/hooks/usePrefersReducedMotion';
import { useUnsavedChanges } from '@/soc/hooks/useDirtyDraft';
import { RegionLoadingState } from '@/soc/components/RegionLoadingState';

/* -------------------------------------------------------------------- page -- */

/** The page's help tip (C8 option 1: explanations live in the help tip, not a line). */
const SETTINGS_HELP =
  'How Agentic SOC reads, investigates, automates and governs your workspace. Changes take effect when you save them.';

export interface SettingsPageProps {
  /** Re-launch the first-run setup wizard. */
  onRerunWizard?: () => void;
  onNavigate?: (page: any, opts?: any) => void;
}

interface VisibleSettingsGroup {
  id: string;
  label: string;
  sections: SettingsSectionDef[];
}

interface SettingsSectionListProps {
  groups: VisibleSettingsGroup[];
  activeSection: SectionId;
  changed: ReadonlySet<string>;
  query: string;
  onSelect: (id: SectionId, anchor?: string) => void;
  pendingSecretChanges?: boolean;
  compact?: boolean;
}

/**
 * The registry-derived Settings navigation shared by the desktop rail and the
 * narrow-screen chooser. The compact copy receives distinct test ids and only mounts
 * while its Sheet is open, so there is one settings landmark in the accessibility tree
 * during routine page use. Group labels are 13px sentence case with no counts (ST3).
 */
function SettingsSectionList({
  groups,
  activeSection,
  changed,
  query,
  onSelect,
  pendingSecretChanges = false,
  compact = false,
}: SettingsSectionListProps) {
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        // A labelled group, not a region landmark: the rail is one navigation landmark,
        // and five region entries inside it would only lengthen the landmark list.
        <div
          key={group.id}
          role="group"
          aria-labelledby={`settings-group-${compact ? 'compact-' : ''}${group.id}`}
        >
          {/* A label, not a heading: the section's h2 is the one heading below the page h1. */}
          <p
            id={`settings-group-${compact ? 'compact-' : ''}${group.id}`}
            className="mb-1 px-2.5 text-sm font-medium text-muted-foreground"
            data-settings-group-label=""
          >
            {group.label}
          </p>

          <div className="flex flex-col gap-0.5">
            {group.sections.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              const modified =
                sectionIsDirty(item.id, changed) || (item.id === 'keys' && pendingSecretChanges);
              const subMatches = matchedAnchorsForSection(item.id, query);
              return (
                <React.Fragment key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.id as SectionId)}
                    aria-current={active ? 'page' : undefined}
                    data-testid={`${compact ? 'settings-mobile-section' : 'settings-section'}-${item.id}`}
                    title={item.blurb}
                    className={cn(
                      'group inline-flex min-h-9 items-center gap-2.5 border-l-2 px-2.5 py-1.5 text-left text-sm transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                      active
                        ? 'border-primary bg-accent/50 font-medium text-foreground'
                        : 'border-transparent text-muted-foreground hover:bg-accent/30 hover:text-foreground',
                    )}
                  >
                    <Icon
                      className={cn(
                        'h-4 w-4 shrink-0',
                        active ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground',
                      )}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate">{item.title}</span>
                    {modified ? (
                      // The section's one unsaved-changes mark (a dot with its words for
                      // assistive technology; the save bar carries the count). In forced
                      // colours the system would drop its fill, so it is drawn in CanvasText.
                      <span className={DIRTY_DOT} data-settings-dirty-dot="">
                        <span className="sr-only">Unsaved changes</span>
                      </span>
                    ) : null}
                  </button>

                  {subMatches.length > 0 ? (
                    <div className="ml-7 flex flex-col gap-0.5 border-l border-border pl-2">
                      {subMatches.map((anchor) => (
                        <button
                          key={anchor.anchor}
                          type="button"
                          onClick={() => onSelect(item.id as SectionId, anchor.anchor)}
                          data-testid={`${compact ? 'settings-mobile-anchor' : 'settings-anchor'}-${anchor.anchor}`}
                          title={`Go to ${anchor.label} in ${item.title}`}
                          className="truncate px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                          {anchor.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The unsaved-changes dot. A background-only mark vanishes in forced colours (the system
 * replaces backgrounds), so there it opts out of the adjustment and paints in CanvasText.
 */
const DIRTY_DOT =
  'inline-flex h-2 w-2 shrink-0 rounded-full bg-warning forced-colors:bg-[CanvasText] forced-colors:[forced-color-adjust:none]';

/** Room kept between a revealed rail item and the edge of the rail's visible part. */
const RAIL_REVEAL_MARGIN = 8;

/**
 * Scroll the rail's own scroller, and nothing else, so its current item
 * (`aria-current="page"`) sits inside the part of the scroller the viewer can see. That
 * part ends at the scroller's bottom or the window's, whichever is higher: at rest the
 * sticky rail runs below the fold. `Element.scrollIntoView` is not used, because it would
 * also scroll the document. A hidden scroller (the desktop rail on a phone) is left alone.
 */
function revealCurrentRailItem(scroller: HTMLElement | null): void {
  if (!scroller) return;
  const item = scroller.querySelector<HTMLElement>('[aria-current="page"]');
  if (!item) return;
  const box = scroller.getBoundingClientRect();
  const top = Math.max(box.top, 0);
  const bottom = Math.min(box.bottom, window.innerHeight || box.bottom);
  if (bottom - top <= 0) return;
  const rect = item.getBoundingClientRect();
  let delta = 0;
  if (rect.top < top + RAIL_REVEAL_MARGIN) delta = rect.top - top - RAIL_REVEAL_MARGIN;
  else if (rect.bottom > bottom - RAIL_REVEAL_MARGIN) delta = rect.bottom - bottom + RAIL_REVEAL_MARGIN;
  if (delta !== 0) scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
}

/** "Re-run setup wizard" at the foot of the Settings navigation (C9). */
function RerunWizardButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="w-full justify-start text-muted-foreground hover:text-foreground"
      onClick={onClick}
      data-testid="settings-rerun-wizard"
    >
      <Wand2 aria-hidden />
      Re-run setup wizard
    </Button>
  );
}

interface SettingsSearchProps {
  value: string;
  onChange: (value: string) => void;
  id: string;
}

function SettingsSearch({ value, onChange, id }: SettingsSearchProps) {
  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search settings"
        aria-label="Search settings sections"
        className="h-9 pl-8 pr-8 shadow-none"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear settings search"
          className="absolute right-1 top-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

/** Read the active section from the hash query (`#/settings?s=<id>`). */
function sectionFromHash(): SectionId | null {
  try {
    // Underscores and hyphens, so `#/settings?s=admin_users` and
    // `#/settings?s=discounted-inference` both resolve.
    const m = (window.location.hash || '').match(/[?&]s=([a-z0-9_-]+)/i);
    const id = m?.[1];
    return id && isSectionId(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * Read the in-section group anchor from the hash query (`#/settings?s=<id>&a=<anchor>`),
 * decoded. Returns `null` when absent. Used to scroll to and highlight one `SettingsGroup`
 * on a group-level deep-link. Anchor ids are `[a-z0-9_-]`-shaped.
 */
function anchorFromHash(): string | null {
  try {
    const m = (window.location.hash || '').match(/[?&]a=([a-z0-9_-]+)/i);
    return m?.[1] ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}

export default function Settings({ onRerunWizard, onNavigate: onNavigateProp }: SettingsPageProps) {
  const navigate = useNavigate();
  const onNavigate = onNavigateProp ?? navigate;
  const { hasPermission } = useAuth();
  // Whether the grants could not be loaded: then a refused section says so, with a Retry,
  // never "You do not have access" to a person whose role may hold the grant.
  const grants = usePageGrants();
  // PUT /api/settings needs settings:manage; without it nothing this page saves can land.
  const canSave = hasPermission('settings', 'manage');

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [prefs, setPrefs] = React.useState<Preferences | null>(null);
  const [savedPrefs, setSavedPrefs] = React.useState<Preferences | null>(null);
  const [configured, setConfigured] = React.useState<ConfiguredStatus>({});
  const [readOnly, setReadOnly] = React.useState(false);
  const [models, setModels] = React.useState<ModelsResponse | null>(null);
  const [section, setSectionState] = React.useState<SectionId>(() => sectionFromHash() ?? 'general');
  const [query, setQuery] = React.useState('');
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  // The pending group anchor to scroll+highlight (from `#/settings?s=<id>&a=<anchor>`).
  // Set on mount + on any hashchange carrying an `a=`; cleared once consumed by the
  // scroll/highlight effect so a re-render never re-scrolls.
  const [pendingAnchor, setPendingAnchor] = React.useState<string | null>(() => anchorFromHash());
  const reducedMotion = usePrefersReducedMotion();

  // Persist the active section (and optional group anchor) in the hash query
  // (`#/settings?s=<id>[&a=<anchor>]`) via the ONE shared hash builder, WITHOUT disturbing
  // the router (which keys on the bare page id before `?`). Writing the FULL hash directly
  // is the fix for the historical strip-bug where a bare `#/settings` dropped `?s=`/`&a=`.
  const setSection = React.useCallback((id: SectionId, anchor?: string) => {
    setSectionState(id);
    setPendingAnchor(anchor ?? null);
    try {
      const next = settingsSectionHash(id, anchor);
      if (window.location.hash !== next) window.location.hash = next;
    } catch {
      /* hash is best-effort */
    }
  }, []);

  // Keep the active section + pending anchor in sync with back/forward navigation and
  // with an external deep-link (e.g. a Cmd-K jump that wrote the full hash).
  React.useEffect(() => {
    const onHash = () => {
      const id = sectionFromHash();
      if (id) setSectionState(id);
      const a = anchorFromHash();
      if (a) setPendingAnchor(a);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Scroll to + briefly highlight the deep-linked group once the active section is
  // rendered. Reduced-motion-safe: `scrollIntoView` uses `auto` (no smooth scroll) under
  // reduced motion, and the highlight is a ring flash (box-shadow only, no transform) that
  // the global reduced-motion reset collapses to ~0 duration; either way it self-clears.
  React.useEffect(() => {
    if (!pendingAnchor || loading || !prefs) return;
    // Defer to the next frame so the freshly-rendered section body is in the DOM.
    const raf = window.requestAnimationFrame(() => {
      let el: HTMLElement | null = null;
      try {
        el = document.getElementById(pendingAnchor);
      } catch {
        el = null;
      }
      if (el) {
        el.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
        el.classList.add('animate-settings-highlight');
        window.setTimeout(() => el?.classList.remove('animate-settings-highlight'), 1800);
      }
      setPendingAnchor(null);
    });
    return () => window.cancelAnimationFrame(raf);
    // Re-run when the section changes (a deep-link switches section then anchors).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAnchor, section, loading, prefs, reducedMotion]);

  // buffered secret entries (write-only)
  const [secretDraft, setSecretDraft] = React.useState<Record<string, string>>({});

  // Per-section dirty map: the set of CHANGED top-level editable keys (vs the saved
  // snapshot). Drives the sticky save bar, per-section "modified" dots, and a MINIMAL
  // Save patch (only the changed keys, never the whole object). `sources`/
  // `setup_complete` are excluded as non-editable.
  const changed = React.useMemo(
    () =>
      computeChangedKeys(
        prefs as Record<string, unknown> | null,
        savedPrefs as Record<string, unknown> | null,
      ),
    [prefs, savedPrefs],
  );
  const dirty = changed.size > 0;
  // The save bar counts the VALUES changed, the way the audit log records the same save
  // (five Chat assistant fields are five changes, not one section). The `changed` key set
  // above still drives the minimal patch and the section dots.
  const changedCount = React.useMemo(
    () =>
      changedValueCount(
        prefs as Record<string, unknown> | null,
        savedPrefs as Record<string, unknown> | null,
      ),
    [prefs, savedPrefs],
  );
  const pendingSecretCount = React.useMemo(
    () => Object.values(secretDraft).filter((value) => value.trim().length > 0).length,
    [secretDraft],
  );
  // Settings holds both ordinary preference drafts and write-only secret drafts.
  // Neither may disappear silently on reload/tab close; keep this hook above every
  // loading/error early return so the hook order remains stable through first load.
  useUnsavedChanges(dirty || pendingSecretCount > 0);
  useNavigationBlocker(dirty || pendingSecretCount > 0, {
    title: 'Leave Settings with unsaved changes?',
    description:
      'Your preference and secret drafts have not been saved. Leave this page and discard them?',
    confirmLabel: 'Leave Settings',
    cancelLabel: 'Keep editing',
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [settings, mdl] = await Promise.all([
        api.getSettings(),
        api.getModels().catch(() => null),
      ]);
      setPrefs(settings.prefs);
      setSavedPrefs(settings.prefs);
      setConfigured(settings.configured);
      setReadOnly(settings.read_only);
      setModels(mdl);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Round 21 (R21-RBS review RBS-A1): while Demo Mode is on the settings read overlays the
  // method the Demo holds, so when Demo Mode turns on or off the page reads the settings again
  // and never saves a Demo value as stored. Only a confirmed answer counts (a failed status
  // read is not Demo Mode ending).
  const demo = useDemo();
  const demoSeen = React.useRef<boolean | null>(null);
  const dirtyRef = React.useRef(false);
  dirtyRef.current = dirty;
  React.useEffect(() => {
    if (demo.confirmed !== true) return;
    if (demoSeen.current === null) {
      demoSeen.current = demo.active;
      return;
    }
    if (demoSeen.current === demo.active) return;
    demoSeen.current = demo.active;
    if (dirtyRef.current) toast.message('Demo Mode changed, so the saved settings were read again. Unsaved changes were cleared.');
    void load();
  }, [demo.active, demo.confirmed, load]);

  // Round 20 (LOGS SPEC 6.4): the last refused save's message, shown at the field it names.
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const update = React.useCallback((patch: Partial<Preferences>) => {
    setSaveError(null);
    setPrefs((p) => (p ? { ...p, ...patch } : p));
  }, []);

  const save = React.useCallback(async () => {
    if (!prefs) return;
    // Send ONLY the changed top-level keys (a minimal patch) rather than the whole
    // object, additive/omitted fields are safe, and we never clobber a key the user
    // did not touch (the backend PUT deep-merges). `sources`/`setup_complete` are
    // excluded inside `changedPatch`.
    const patch = changedPatch(
      prefs as Record<string, unknown>,
      savedPrefs as Record<string, unknown> | null,
    );
    const secretPatch: Record<string, string> = {};
    for (const [key, value] of Object.entries(secretDraft)) {
      if (value && value.trim()) secretPatch[key] = value;
    }
    const preferenceCount = Object.keys(patch).length;
    const secretCount = Object.keys(secretPatch).length;
    if (!preferenceCount && !secretCount) {
      toast.message('No changes to save.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    let preferencesSaved = false;
    if (preferenceCount) {
      try {
        const res = await api.putSettings(patch as Partial<Preferences>);
        setPrefs(res.prefs);
        setSavedPrefs(res.prefs);
        // Re-derive the settings lock from the saved response (mirrors the backend's
        // `read_only` = `read_only_settings_mode`), so toggling the lock ON/OFF takes
        // effect immediately instead of only after a full reload.
        setReadOnly(Boolean((res.prefs as Record<string, unknown>).read_only_settings_mode));
        preferencesSaved = true;
      } catch (e) {
        const message = errMsg(e, 'Could not save settings.');
        setSaveError(message);
        toast.error(message);
        setSaving(false);
        return;
      }
    }

    if (secretCount) {
      try {
        const res = await api.updateSecrets(secretPatch);
        setConfigured(res.configured);
        // Clear only the values that were actually submitted. This keeps a newer value
        // recoverable if an input event landed while the request was being scheduled.
        setSecretDraft((current) => {
          const next = { ...current };
          for (const [key, submitted] of Object.entries(secretPatch)) {
            if (next[key] === submitted) delete next[key];
          }
          return next;
        });
      } catch (e) {
        toast.error(
          preferencesSaved
            ? `Preferences were saved, but secret keys still need attention. ${errMsg(e, 'Could not update keys.')}`
            : errMsg(e, 'Could not update keys.'),
        );
        setSaving(false);
        return;
      }
    }

    toast.success(
      preferenceCount && secretCount
        ? 'Settings and secret keys saved.'
        : secretCount
          ? 'Secret keys updated.'
          : 'Settings saved.',
    );
    setSaving(false);
  }, [prefs, savedPrefs, secretDraft]);

  // Discard: revert the working draft to the last saved snapshot (a clean revert,
  // not a re-fetch, so an in-flight server change is not pulled in mid-edit).
  const discard = React.useCallback(() => {
    setPrefs(savedPrefs);
    setSecretDraft({});
  }, [savedPrefs]);

  // Filtered, RBAC-aware grouped section list for the rail. A section with a `perm`
  // is hidden from users without the grant; the search matches title/blurb/keywords.
  // RULES OF HOOKS: these hooks MUST run unconditionally, i.e. ABOVE the
  // `if (loading)` / `if (!prefs)` early returns below. If they sit after a return,
  // the hook count changes once `loading` flips false on the first data load and React
  // throws #310 ("Rendered more hooks than during the previous render"). They read only
  // query/hasPermission/section state (never `prefs`), so hoisting is safe. Do NOT move
  // them back down, and do not add early returns between hooks.
  const visibleGroups = React.useMemo(() => {
    return SECTION_GROUPS.map((g) => ({
      ...g,
      sections: g.sections.filter((s) => {
        if (s.perm && !hasPermission(s.perm.resource, s.perm.action)) return false;
        // Round-5 Sett-C: deepened section- AND setting-level match, a hit on any group
        // within a section (e.g. "auto-close", "kill switch") keeps the section visible.
        return sectionMatchesQuery(s, query);
      }),
    })).filter((g) => g.sections.length > 0);
  }, [hasPermission, query]);

  const flatVisible = React.useMemo(
    () => visibleGroups.flatMap((g) => g.sections),
    [visibleGroups],
  );

  // Whether the viewer may open the active section. A section they may not open stays
  // selected: a deep link to it (`#/settings?s=admin_users`, `#/users`) shows the
  // Restricted notice below, never a silent switch to another section.
  const activeDefForAccess = SECTION_BY_ID[section];
  const activeAllowed =
    !activeDefForAccess?.perm ||
    hasPermission(activeDefForAccess.perm.resource, activeDefForAccess.perm.action);

  // If a search hides the active section, jump to the first section that matches. Use
  // `setSection` (the hash-writing callback), NOT the bare `setSectionState`, so the
  // `#/settings?s=<id>` hash stays in sync with the auto-selected section (otherwise a
  // reload / back-forward would snap back to the now-hidden section id). Without a
  // search, a section the viewer may not open is left where the link put it.
  React.useEffect(() => {
    if (!flatVisible.length || flatVisible.some((s) => s.id === section)) return;
    if (!activeAllowed && !query.trim()) return;
    setSection(flatVisible[0].id as SectionId);
  }, [activeAllowed, flatVisible, query, section, setSection]);

  // Keep the current section's rail item in view (composites-01). A deep link, a hash
  // change or a cleared search can select a section low in the rail, and the rail scrolls
  // on its own, so without this the highlighted item can sit below the fold and the
  // viewer cannot see which section is open. Only the rail's own scroller moves (never the
  // document, so an in-section anchor scroll is not disturbed), and the move is instant,
  // which also honours reduced motion.
  const desktopRailRef = React.useRef<HTMLDivElement | null>(null);
  const compactRailRef = React.useRef<HTMLElement | null>(null);
  const railReady = !loading && prefs !== null;
  React.useEffect(() => {
    if (!railReady) return undefined;
    const raf = window.requestAnimationFrame(() => {
      revealCurrentRailItem(desktopRailRef.current);
      if (mobileNavOpen) revealCurrentRailItem(compactRailRef.current);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [railReady, section, query, mobileNavOpen]);

  /* ------------------------------------------------------------- states ---- */

  if (loading) {
    // The header, then the page's own grid: a static rail frame and the content column's
    // region (Round 21, UIL 7.1).
    return (
      <PageContainer variant="wide">
        <PageHeader title="Settings" help={SETTINGS_HELP} />
        <div className="grid border-t border-border lg:grid-cols-[248px_minmax(0,1fr)]" data-testid="settings-loading">
          <span className="route-frame__rail hidden lg:block" aria-hidden />
          <div className="min-w-0 py-6 lg:pl-6">
            <RegionLoadingState page="settings" layout="panel" shape="panel" label="Loading settings" />
          </div>
        </div>
      </PageContainer>
    );
  }

  if (!prefs) {
    // Round 20 (HEALTH-D16): Health needs no preferences, and it is the page that can say
    // why they failed (a store that refuses reads still answers the health read). On the
    // Health section the failure shows above Health, without the rail; on any other
    // section a reader of Settings gets one line pointing there. This branch runs after
    // every hook of the component, so the hook order never changes.
    const canReadHealth = hasPermission('settings', 'read');
    const healthDef = SECTION_BY_ID.health;
    return (
      <PageContainer variant="wide">
        <PageHeader title="Settings" help={SETTINGS_HELP} />
        <LoadError
          error={error}
          fallback="The backend did not return preferences. Check connectivity and try again."
          title="Could not load settings"
          onRetry={() => void load()}
        />
        {canReadHealth && section === 'health' && healthDef ? (
          <div className="mt-8" data-testid="settings-health-without-prefs">
            <SettingsSectionContext.Provider
              value={{
                title: healthDef.title,
                help: healthDef.help ?? healthDef.blurb,
                askTopic: settingsTopic(healthDef.id),
                width: 'full',
              }}
            >
              <HealthSettingsSection />
            </SettingsSectionContext.Provider>
          </div>
        ) : canReadHealth ? (
          <p className="mt-3 text-sm text-muted-foreground" data-testid="settings-open-health">
            Health may show why.{' '}
            <a
              href="#/settings?s=health"
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                setSection('health');
              }}
              className="font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Open Health
            </a>
          </p>
        ) : null}
      </PageContainer>
    );
  }

  // The single render context handed to whichever section is active. `prefs` is
  // guaranteed non-null here (past the early returns above).
  const renderCtx: SectionRenderContext = {
    prefs,
    persistedPrefs: savedPrefs ?? prefs,
    update,
    models,
    configured,
    readOnly,
    onNavigate: onNavigate as SectionRenderContext['onNavigate'],
    setSection,
    canSave,
    secretDraft,
    setSecretDraft,
    saving,
  };

  const activeDef = SECTION_BY_ID[section] ?? SECTION_BY_ID.general;
  const fullWidth = FULL_WIDTH_SECTIONS.has(activeDef.id);
  const activeSectionDirty =
    sectionIsDirty(activeDef.id, changed) || (activeDef.id === 'keys' && pendingSecretCount > 0);
  const pendingChangeCount = changedCount + pendingSecretCount;
  // The write-only footer belongs to sections that hold preferences or secrets (ST4), and
  // never to a section the viewer may not open (it shows only the Restricted notice).
  const savesThroughPage =
    activeAllowed && (activeDef.id in SECTION_KEYS || activeDef.id === 'keys');
  const showSaveNote = savesThroughPage;
  // A viewer without settings:manage may read this section but not save it: a live
  // condition, so it is the one warning above the section (never on a section that saves
  // through its own controls, such as Profile or Users). While the grants are unknown
  // (their read failed) the check denies without saying anything about the role, so the
  // section is not called view-only: the load failure and its Retry sit there instead.
  const viewOnly = !canSave && savesThroughPage && !grants.unknown;
  const saveGrantUnknown = !canSave && savesThroughPage && grants.unknown;

  /**
   * Render the active section from the registry, inside the context its
   * `SettingsSection` reads (its title, help, "Ask about this" topic and unsaved state).
   * Perm-gated sections are wrapped in a <Can> guard so a direct deep-link
   * (`#/settings?s=admin_users`, or `#/users`, which the router sends there) that the
   * rail does not offer shows the section's title and the Console's one permission state
   * ("Access restricted", "You do not have access to Users."), never the body: nothing
   * behind the guard mounts, so none of its requests is sent. While the grants are
   * unknown (their read failed) the title sits over a load failure with a Retry instead.
   * The no-perm personal sections render unguarded (auth-off back-compat).
   */
  const renderSection = (def: SettingsSectionDef): React.ReactNode => {
    const body = def.Component(renderCtx);
    const refusedTitleId = `settings-refused-${def.id}-title`;
    const content = def.perm ? (
      <Can
        resource={def.perm.resource}
        action={def.perm.action}
        fallback={
          <section
            aria-labelledby={refusedTitleId}
            className="min-w-0"
            data-testid={grants.unknown ? 'settings-section-unavailable' : 'settings-section-restricted'}
          >
            {/* The section's `h2`, in the classes every section title uses, so the page
                still names what was opened (the rail offers no item for it). */}
            <h2 id={refusedTitleId} className="min-w-0 break-words text-2xl text-foreground">
              {def.title}
            </h2>
            {grants.unknown ? (
              <GrantsUnknownNotice
                className="mt-6 xl:mt-8"
                onRetry={grants.reload}
                fallback="Try again to load this section."
              />
            ) : (
              <Unauthorized message={`You do not have access to ${def.title}.`} />
            )}
          </section>
        }
      >
        {body}
      </Can>
    ) : (
      body
    );
    return (
      <SettingsSectionContext.Provider
        value={{
          title: def.title,
          // The registry is the one source of a section's help (its blurb when it has
          // none), so the rail, the help tip and the Help Center never disagree.
          help: def.help ?? def.blurb,
          askTopic: settingsTopic(def.id),
          modified: activeSectionDirty,
          width: fullWidth ? 'full' : 'form',
          saveError,
        }}
      >
        {content}
      </SettingsSectionContext.Provider>
    );
  };

  const selectFromCompactNav = (id: SectionId, anchor?: string) => {
    setSection(id, anchor);
    setMobileNavOpen(false);
  };

  // When the settings lock is ON, Save is disabled, EXCEPT when the operator's pending
  // draft turns the lock itself back OFF. That is the one PUT the backend explicitly
  // permits while locked (`read_only_settings_mode: false`), so blocking it would make
  // the lock a one-way trap only recoverable via a raw API call.
  const unlockingNow =
    canSave && readOnly && (prefs as Record<string, unknown>).read_only_settings_mode === false;
  // Without settings:manage the server refuses every save, so Save stays off whatever the
  // lock says (the lock's own exception, turning it off, needs the same permission).
  const saveLocked = !canSave || (readOnly && !unlockingNow);
  const saveWidth = fullWidth ? 'full' : 'form';

  return (
    <PageContainer variant="wide">
      <PageHeader title="Settings" help={SETTINGS_HELP} />

      {readOnly && canSave ? (
        // A live condition, not an explanation: the settings lock is on right now.
        <Callout intent="warning" title="Settings are read-only">
          Changes cannot be saved while the settings lock is on. Turn it off in Advanced to make
          changes again.
        </Callout>
      ) : null}

      {/* Narrow layouts use a single contextual chooser instead of stacking the entire
          section rail above the active editor. The full grouped, searchable list mounts
          inside the Sheet only while open. */}
      <div className="lg:hidden">
        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="h-auto w-full justify-between px-3 py-2 text-left"
              data-testid="settings-mobile-nav-trigger"
              // The name carries the unsaved state the dot shows (status never by colour
              // alone, SPEC §3.3).
              aria-label={`Settings section: ${activeDef.title}${activeSectionDirty ? ', unsaved changes' : ''}. Choose a section`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Menu className="h-4 w-4 text-muted-foreground" aria-hidden />
                <span className="min-w-0 truncate text-sm text-foreground">{activeDef.title}</span>
                {activeSectionDirty ? <span className={DIRTY_DOT} aria-hidden /> : null}
              </span>
              <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" size="sm" className="gap-0">
            <SheetHeader>
              <SheetTitle>Settings</SheetTitle>
              <SheetDescription>Choose a section.</SheetDescription>
            </SheetHeader>
            <div className="border-b border-border p-4">
              <SettingsSearch id="settings-search-compact" value={query} onChange={setQuery} />
            </div>
            <nav
              ref={compactRailRef}
              aria-label="Settings categories"
              data-testid="settings-compact-section-scroll"
              className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain p-4"
            >
              {flatVisible.length === 0 ? (
                <p className="px-2 py-4 text-sm text-muted-foreground">No sections match “{query}”.</p>
              ) : (
                <SettingsSectionList
                  groups={visibleGroups}
                  activeSection={section}
                  changed={changed}
                  query={query}
                  onSelect={selectFromCompactNav}
                  pendingSecretChanges={pendingSecretCount > 0}
                  compact
                />
              )}
            </nav>
            {onRerunWizard ? (
              <div className="border-t border-border p-4">
                <RerunWizardButton
                  onClick={() => {
                    setMobileNavOpen(false);
                    onRerunWizard();
                  }}
                />
              </div>
            ) : null}
          </SheetContent>
        </Sheet>
      </div>

      <div className="grid border-t border-border lg:grid-cols-[248px_minmax(0,1fr)]">
        {/* Desktop section rail: one quiet, sticky index with the search fixed above a
            separately scrolling registry-derived section list and "Re-run setup wizard"
            at its foot. */}
        <aside className="hidden border-r border-border pr-5 pt-5 lg:block">
          <nav
            aria-label="Settings categories"
            className="sticky top-[calc(var(--header-h)+1rem)] flex max-h-[calc(100dvh-var(--header-h)-2rem)] min-h-0 flex-col"
          >
            <SettingsSearch id="settings-search-desktop" value={query} onChange={setQuery} />
            <div
              ref={desktopRailRef}
              data-testid="settings-desktop-section-scroll"
              className="mt-4 min-h-0 overflow-y-auto overscroll-y-contain pr-1"
            >
              {flatVisible.length === 0 ? (
                <p className="px-2 py-4 text-sm text-muted-foreground">No sections match “{query}”.</p>
              ) : (
                <SettingsSectionList
                  groups={visibleGroups}
                  activeSection={section}
                  changed={changed}
                  query={query}
                  onSelect={setSection}
                  pendingSecretChanges={pendingSecretCount > 0}
                />
              )}
            </div>
            {onRerunWizard ? (
              <div className="mt-3 border-t border-border pb-4 pt-3">
                <RerunWizardButton onClick={onRerunWizard} />
              </div>
            ) : null}
          </nav>
        </aside>

        <div className="min-w-0 pt-6 lg:pl-8 xl:pt-8" data-testid="settings-active-section">
          {viewOnly ? (
            <Callout
              intent="warning"
              title="You can view these settings but not change them"
              className={cn('mb-6 xl:mb-8', saveWidth === 'form' && SETTINGS_FORM_MAX_WIDTH)}
              data-testid="settings-view-only"
            >
              Changing them needs the settings management permission. Ask an administrator.
            </Callout>
          ) : saveGrantUnknown ? (
            <GrantsUnknownNotice
              className={cn('mb-6 xl:mb-8', saveWidth === 'form' && SETTINGS_FORM_MAX_WIDTH)}
              onRetry={grants.reload}
              fallback="Try again to check whether you can change these settings."
            />
          ) : null}
          {renderSection(activeDef)}

          {/* One Settings-wide save and discard bar for ordinary preferences and
              write-only secret drafts, capped to the section's width. Each API keeps its
              narrow partial-update contract. */}
          <StickySaveBar
            visible={dirty || pendingSecretCount > 0}
            busy={saving}
            saveDisabled={saveLocked}
            onSave={() => void save()}
            onDiscard={discard}
            width={saveWidth}
            saveLabel={unlockingNow ? 'Unlock and save' : 'Save changes'}
            message={
              !canSave
                ? grants.unknown
                  ? GRANTS_UNKNOWN_TITLE
                  : 'You can view these settings but not change them.'
                : saveLocked
                ? 'Settings are read-only. Turn off the settings lock in Advanced to save.'
                : unlockingNow
                  ? `Saving will unlock settings and apply ${pendingChangeCount} pending ${pendingChangeCount === 1 ? 'change' : 'changes'}.`
                  : changedCount > 0 && pendingSecretCount > 0
                    ? `${pendingChangeCount} unsaved changes: ${changedCount} ${changedCount === 1 ? 'preference' : 'preferences'} and ${pendingSecretCount} secret ${pendingSecretCount === 1 ? 'value' : 'values'}.`
                    : pendingSecretCount > 0
                      ? `${pendingSecretCount} unsaved secret ${pendingSecretCount === 1 ? 'value' : 'values'}.`
                      : `${changedCount} unsaved ${changedCount === 1 ? 'change' : 'changes'}.`
            }
          />

          {showSaveNote ? (
            <p
              className={cn(
                'mt-10 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground',
                saveWidth === 'form' && SETTINGS_FORM_MAX_WIDTH,
              )}
              data-testid="settings-save-note"
            >
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                Preference changes take effect after Save. Secret values stay write-only; the
                Console only reports whether a key is configured.
              </span>
            </p>
          ) : null}
        </div>
      </div>
    </PageContainer>
  );
}
