/**
 * Global Command Palette (Cmd/Ctrl-K) — the keyboard-first jump + search surface
 * for the SOC console (Round-2 W7c).
 *
 * A single cmdk dialog, mounted ONCE in the shell, that:
 *   (a) starts with RBAC-filtered top-level destinations and progressively reveals
 *       child pages + Settings sections after the operator types a query;
 *   (b) debounce-queries GET /api/search?q= for cases + sources and lets the
 *       operator open one;
 *   (c) offers quick actions (New chat, Toggle theme, Go to Settings, Enable demo
 *       mode — admin only) and, LAST, the chat entries (Search chats, Open Reports, and
 *       finally "Ask AI: <text>" — SPEC §10.4a), which load as a LAZY chunk so the entry
 *       stays small. They render after every page/action/setting match so Enter on a
 *       typed page name still opens that page (cmdk selects the first item);
 *   (d) remembers recently-jumped targets (localStorage) and surfaces them first.
 *
 * What Enter opens is always the first row on screen (Round 18): pages whose name is,
 * starts with, or has a word starting with the query lead under "Go to page", and when
 * the remote case and source hits arrive (they render above the local rows cmdk had
 * already selected) the selection moves back to the first row, unless the person has
 * already moved it with the keyboard or the pointer. Each opening starts on the first row
 * too, never on the row a previous jump left selected.
 *
 * SECURITY (#9): every case/source title, entity value and source name returned by
 * the search API is operator-/log-derived UNTRUSTED data — it is rendered here as
 * PLAIN text only (cmdk renders children as text), never as markup. cmdk's own
 * fuzzy filter is DISABLED for the remote results (`shouldFilter={false}`) so the
 * server's ranking is authoritative; nav/action items are filtered client-side.
 */
import * as React from 'react';
import {
  ArrowRight,
  Briefcase,
  Compass,
  Database,
  FlaskConical,
  MessageSquarePlus,
  Moon,
  Settings as SettingsIcon,
  Sun,
  History,
  type LucideIcon,
} from 'lucide-react';
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
  CommandShortcut,
} from '@/ui/command';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/ui/dialog';
import { api } from '@/lib/api';
import type { NavOpts, SearchResult } from '@/lib/types';
import { useAuth } from '@/soc/auth';
import { usePrefs } from '@/soc/prefs';
import { useTheme } from '@/soc/theme';
import { useDemo } from '@/soc/demo';
import {
  NAV_FOOTER_ITEMS,
  NAV_GROUPS,
  isPageId,
  navCurrentLabel,
  navDest,
  navLabel,
  navTarget,
  navVisible,
  type PageId,
} from '@/soc/nav';
import { redirectRoute, type Navigate } from '@/soc/router';
// The always-on command palette needs only the section SEARCH metadata, never a
// Settings renderer — import from the COMPONENT-FREE meta module so the heavy Settings
// component tree stays out of the first-paint entry chunk (Round-5 Coupling-A).
import { searchJumpTargets } from '@/soc/pages/settings/settings-sections-meta';
import { TOUR_CATALOG } from '@/soc/tours/catalog';
import { resumeTourLabel, takeTourLabel, TOUR_COPY } from '@/soc/tours/copy';
import { startTour, tourAvailable, tourStateOf } from '@/soc/tours/entry';

/** The words that list every guided tour in search (TOUR SPEC 5.8 item 2). */
const TOUR_SEARCH_WORDS = 'tour tours guided guide walkthrough onboarding introduction';

// The chat entries + chat search (chat revamp): lazy, never in the entry chunk.
const PaletteSearch = React.lazy(() => import('@/soc/chat/report/PaletteSearch'));

const RECENTS_KEY = 'tlsoc.cmdk.recents';
const RECENTS_MAX = 6;

/** At most this many pages lead under "Go to page"; the rest stay in their rail groups. */
const LEAD_PAGES_MAX = 5;

/** Keys that move cmdk's selection: after one, the person's choice is kept. */
const SELECTION_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp']);

/**
 * How strongly a page name answers the query: 0 when it IS the query, 1 when it starts
 * with it, 2 when one of its words does ("log" finds "Audit log"), `null` otherwise. A
 * name that merely contains the letters ("og" in "Audit log") is not a lead.
 */
export function pageLeadRank(label: string, term: string): 0 | 1 | 2 | null {
  if (!term) return null;
  const name = label.toLowerCase();
  if (name === term) return 0;
  if (name.startsWith(term)) return 1;
  if (name.split(/[^a-z0-9']+/).some((word) => word.startsWith(term))) return 2;
  return null;
}

/**
 * A recently-jumped palette target persisted in localStorage. `kind: 'item'` marks a
 * jump to one thing on a page (a case, a Settings section) whose own label is kept; a
 * page jump (`'page'`, or no kind in entries saved before Round 14) is shown by the
 * page's current navigation name.
 */
interface RecentItem {
  page: PageId;
  label: string;
  kind?: 'page' | 'item';
}

/**
 * A stored recent as it reads today: a retired route resolves to its destination (the
 * old "Response playbooks" entry opens Runbooks), and a page jump takes the name the
 * navigation gives that page now, so retired names never come back from storage.
 */
function currentRecent(r: RecentItem): RecentItem {
  const page = redirectRoute(r.page).page;
  if (r.kind === 'item' && page === r.page) return r;
  return { page, label: navCurrentLabel(page) ?? navLabel(page), kind: 'page' };
}

function loadRecents(): RecentItem[] {
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<PageId>();
    return parsed
      .filter(
        (r): r is RecentItem =>
          !!r &&
          typeof r === 'object' &&
          typeof (r as RecentItem).page === 'string' &&
          isPageId((r as RecentItem).page) &&
          typeof (r as RecentItem).label === 'string',
      )
      .map(currentRecent)
      .filter((r) => {
        // Two entries that now open the same page show once (the newer one).
        if (seen.has(r.page)) return false;
        seen.add(r.page);
        return true;
      })
      .slice(0, RECENTS_MAX);
  } catch {
    return [];
  }
}

function pushRecent(item: RecentItem): void {
  try {
    const entry = currentRecent(item);
    const next = [entry, ...loadRecents().filter((r) => r.page !== entry.page)].slice(
      0,
      RECENTS_MAX,
    );
    window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    /* best effort: recents are cosmetic */
  }
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Navigate to a page (rail + Settings-section targets resolve through this). */
  onNavigate: Navigate;
}

/**
 * The mounted-once command palette. Owns its own query state + debounced remote
 * search; resets when the dialog closes.
 */
export function CommandPalette({ open, onOpenChange, onNavigate }: CommandPaletteProps) {
  const { hasPermission, username } = useAuth();
  const { setThemeMode, prefs } = usePrefs();
  const { isDark } = useTheme();
  const { active: demoActive, refresh: refreshDemo } = useDemo();

  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<SearchResult | null>(null);
  const [recents, setRecents] = React.useState<RecentItem[]>([]);
  // cmdk's selection, controlled so the palette can move it back to the first row when
  // remote hits arrive above it (what Enter opens must be the row on top).
  const [selected, setSelected] = React.useState('');
  // The list element, held in state so the first-row effect below runs again once the
  // dialog's portal has mounted it (it is not there yet in the render where `open` flips).
  const [listEl, setListEl] = React.useState<HTMLDivElement | null>(null);
  // True once the person moved the selection (keys or pointer) since the query changed.
  const chosenRef = React.useRef(false);
  React.useEffect(() => {
    chosenRef.current = false;
  }, [query]);

  // Refresh the recents list each time the palette opens; clear the query on close. The
  // selection starts afresh both ways: cmdk re-selects a row of the closing list when the
  // query clears, and a value kept from the last jump would otherwise stay selected below
  // the refreshed Recent rows when the palette opens again.
  React.useEffect(() => {
    setSelected('');
    chosenRef.current = false;
    if (open) {
      setRecents(loadRecents());
    } else {
      setQuery('');
      setResults(null);
    }
  }, [open]);

  // Debounced remote search (cases + sources). A short/blank query clears results
  // (the nav/quick-actions still render). Stale responses are dropped via a token.
  React.useEffect(() => {
    if (!open) return undefined;
    const term = query.trim();
    if (term.length < 2) {
      setResults(null);
      return undefined;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      void api
        .search(term, 20)
        .then((res) => {
          if (alive) setResults(res);
        })
        .catch(() => {
          if (alive) setResults(null);
        });
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query, open]);

  // Remote hits render ABOVE the local rows cmdk selected when the query changed, so a
  // query such as "case" or a case number left Enter on a row below (often off screen).
  // Once they arrive, select the first row again and keep it in view, unless the person
  // already chose a row. The same holds when the palette opens (once its list has
  // mounted) and when the Recent rows load above the rest. Layout effect: the new rows
  // are registered with cmdk by now (children's layout effects run first) and the move
  // lands before paint.
  React.useLayoutEffect(() => {
    if (!open || !listEl || chosenRef.current) return;
    const first = listEl.querySelector<HTMLElement>('[cmdk-item]:not([aria-disabled="true"])');
    const value = first?.getAttribute('data-value');
    if (!first || !value) return;
    setSelected(value);
    first.scrollIntoView?.({ block: 'nearest' });
  }, [results, recents, open, listEl]);

  // Navigate + record the jump + close. Settings-section nav ids are valid PageIds. A
  // page jump is remembered by the page's navigation name; an `item` jump (a source)
  // keeps its own label.
  const go = React.useCallback(
    (page: PageId, label: string, opts?: NavOpts, kind: RecentItem['kind'] = 'page') => {
      pushRecent({ page, label, kind });
      // Plain jumps keep the one-argument call the shell (and its tests) rely on.
      if (opts) onNavigate(page, opts);
      else onNavigate(page);
      onOpenChange(false);
    },
    [onNavigate, onOpenChange],
  );

  // RBAC-filtered nav jump targets (mirrors the shell): each group's visible top-level
  // items PLUS their disclosure children, each gated through the one visibility authority
  // (`navVisible`), flattened so EVERY routable page is a Cmd-K target, not just the rail
  // hosts. A target opens exactly what the navigation opens (Round 14, SPEC §2.2 item 13):
  // a host its `target` (the Overview row: the Dashboards library, or the Cyber Defence
  // Center without `metrics:view`), a child its page ("Cyber Defence Center" opens
  // `#/overview`). A parent host and a child can share a PageId (e.g. `chat`), so targets
  // carry a unique `key`/`value` (host = `nav-<id>`, child = `navc-<parent>-<id>`); the
  // `nav-<id>` host values are relied on by the command-palette spec.
  const navGroups = React.useMemo<
    {
      id: string;
      label: string;
      targets: {
        id: PageId;
        label: string;
        icon?: LucideIcon;
        key: string;
        depth: 'host' | 'child';
      }[];
    }[]
  >(
    () =>
      [
        ...NAV_GROUPS,
        ...(NAV_FOOTER_ITEMS.length > 0
          ? [{ id: 'help', label: 'Help', items: NAV_FOOTER_ITEMS }]
          : []),
      ].map((group) => {
        const targets: {
          id: PageId;
          label: string;
          icon?: LucideIcon;
          key: string;
          depth: 'host' | 'child';
        }[] = [];
        for (const item of group.items) {
          if (!navVisible(item, hasPermission)) continue;
          targets.push({
            id: navTarget(item, hasPermission),
            label: item.label,
            icon: item.icon,
            key: `nav-${item.id}`,
            depth: 'host',
          });
          for (const child of item.children ?? []) {
            if (!navVisible(child, hasPermission)) continue;
            targets.push({
              id: navDest(child),
              label: child.label,
              icon: child.icon ?? item.icon,
              key: `navc-${item.id}-${child.id}`,
              depth: 'child',
            });
          }
        }
        return { id: group.id, label: group.label, targets };
      }).filter((g) => g.targets.length > 0),
    [hasPermission],
  );

  const canManageSettings = hasPermission('settings', 'manage');

  // Settings sections + setting-level cards as jump targets (Round-5 Sett-C), sourced
  // from the ONE lifted registry with the SAME RBAC filter as the Settings rail. The
  // blank discovery state intentionally shows none of this deep structure; a term
  // reveals the matching section/card and jumps straight to it via
  // #/settings?s=<section>&a=<anchor>. Capped so the palette stays scannable.
  const settingsTargets = React.useMemo(
    () => searchJumpTargets(query, hasPermission).slice(0, 8),
    [query, hasPermission],
  );

  // We run cmdk with shouldFilter=false so the SERVER ranking of remote (case/source)
  // hits is authoritative — cmdk's own fuzzy filter would otherwise hide a hit whose
  // title doesn't literally contain the typed term. The local (nav/action/recent)
  // items are filtered by this simple substring match instead.
  const term = query.trim().toLowerCase();
  const localMatch = React.useCallback(
    (...parts: string[]): boolean => {
      if (!term) return true;
      return parts.join(' ').toLowerCase().includes(term);
    },
    [term],
  );
  const showRecents = term.length === 0 && recents.length > 0;
  const isDiscoveryState = term.length === 0;

  // Pages lead (Round 14, widened in Round 18): a page whose name IS the query first, then
  // the pages whose name starts with it, then those with a word that starts with it, at
  // most LEAD_PAGES_MAX. Typing "Approvals", "appro", "case" or "audit" opens that page on
  // Enter, never a Settings section, an action or a search hit whose words merely contain
  // it. Each such page is listed once, here, and left out of its rail group below (cmdk
  // values stay unique).
  const leadPages = React.useMemo(() => {
    if (!term) return [];
    const seen = new Set<string>();
    const ranked: { rank: number; order: number; target: (typeof navGroups)[number]['targets'][number] }[] = [];
    for (const group of navGroups) {
      for (const t of group.targets) {
        const rank = pageLeadRank(t.label, term);
        if (rank === null || seen.has(t.key)) continue;
        seen.add(t.key);
        ranked.push({ rank, order: ranked.length, target: t });
      }
    }
    return ranked
      .sort((a, b) => a.rank - b.rank || a.order - b.order)
      .slice(0, LEAD_PAGES_MAX)
      .map((r) => r.target);
  }, [navGroups, term]);
  const leadKeys = new Set(leadPages.map((t) => t.key));

  const navItem = (t: (typeof navGroups)[number]['targets'][number]) => {
    const Icon = t.icon;
    return (
      // `group` here is load-bearing: the ArrowRight below reveals via the
      // `group-data-[selected=true]` variant, which needs an ancestor with
      // the literal `group` class carrying cmdk's `data-selected`.
      <CommandItem key={t.key} value={t.key} className="group" onSelect={() => go(t.id, t.label)}>
        {Icon ? <Icon aria-hidden /> : null}
        <span>{t.label}</span>
        <ArrowRight className="ml-auto opacity-0 group-data-[selected=true]:opacity-60" aria-hidden />
      </CommandItem>
    );
  };
  const matchNewChat = localMatch('new chat workspace investigate assistant');
  const matchTheme = localMatch('toggle theme dark light appearance');
  const matchSettings = localMatch('go to settings preferences configuration');
  const matchDemo = canManageSettings && !demoActive && localMatch('enable demo mode synthetic sandbox');
  const showActions = matchNewChat || matchTheme || matchSettings || matchDemo;
  // Round 21 (TOUR SPEC 5.8 item 2, W11): the guided tours a typed query names ("tour" lists
  // them all, "logs" lists Search logs), only with a query and only those this viewer can take.
  const tourMatches = term
    ? TOUR_CATALOG.filter(
        (entry) => tourAvailable(entry.id, hasPermission) && localMatch(TOUR_SEARCH_WORDS, entry.title, ...entry.keywords),
      )
    : [];
  const res = results;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* hideClose: the palette's full-bleed search input owns the top row, so the
          built-in top-right X would overlap it — suppress it (#14). */}
      <DialogContent hideClose className="overflow-hidden p-0 sm:max-w-[640px]">
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">
          Jump to a page, search cases and sources, or run a quick action.
        </DialogDescription>
        {/* shouldFilter=false: the SERVER ranks remote case/source hits; the local
            nav/action/recent items are filtered in render by `localMatch`. */}
        <Command
          shouldFilter={false}
          loop
          value={selected}
          onValueChange={setSelected}
          onKeyDown={(event) => {
            if (SELECTION_KEYS.has(event.key)) chosenRef.current = true;
          }}
        >
          <CommandInput
            placeholder="Search cases, sources, settings, or actions…"
            value={query}
            onValueChange={setQuery}
            /* eslint-disable-next-line jsx-a11y/no-autofocus -- deliberate focus placement on the primary field of a focused dialog/login flow; behavior-preserving */
            autoFocus
          />
          <CommandList
            ref={setListEl}
            className="max-h-[min(60dvh,420px)]"
            onPointerMove={() => {
              chosenRef.current = true;
            }}
          >
            <CommandEmpty>No results.</CommandEmpty>

            {/* The pages the query names: first, so they take the default Enter. */}
            {leadPages.length > 0 ? (
              <CommandGroup heading="Go to page">{leadPages.map(navItem)}</CommandGroup>
            ) : null}

            {/* Recently visited (only on an empty query). */}
            {showRecents ? (
              <CommandGroup heading="Recent">
                {recents.map((r) => (
                  <CommandItem
                    key={`recent-${r.page}`}
                    value={`recent ${r.label} ${r.page}`}
                    onSelect={() => go(r.page, r.label, undefined, r.kind)}
                  >
                    <History aria-hidden />
                    <span>{r.label}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}

            {/* Remote: case hits (UNTRUSTED text → plain). */}
            {res && res.cases.length > 0 ? (
              <CommandGroup heading="Cases">
                {res.cases.map((c) => (
                  <CommandItem
                    key={`case-${c.id}`}
                    // Force a match (server already ranked) — include the id so it is unique.
                    value={`case ${c.id} ${c.case_number ?? ''} ${c.title ?? ''} ${c.entity ?? ''}`}
                    onSelect={() => {
                      pushRecent({ page: 'cases', label: c.title || c.id, kind: 'item' });
                      onNavigate('cases', { caseId: c.id });
                      onOpenChange(false);
                    }}
                  >
                    <Briefcase aria-hidden />
                    <span className="truncate">{c.title || c.id}</span>
                    <CommandShortcut className="tracking-normal">
                      {c.case_number || c.id}
                    </CommandShortcut>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}

            {/* Remote: source hits (UNTRUSTED text → plain). */}
            {res && res.sources.length > 0 ? (
              <CommandGroup heading="Sources">
                {res.sources.map((s) => (
                  <CommandItem
                    key={`source-${s.id}`}
                    value={`source ${s.id} ${s.label ?? ''} ${s.source_type ?? ''}`}
                    onSelect={() => go('sources', s.label || s.id, undefined, 'item')}
                  >
                    <Database aria-hidden />
                    <span className="truncate">{s.label || s.id}</span>
                    {s.source_type ? (
                      <CommandShortcut className="tracking-normal">
                        {s.source_type}
                      </CommandShortcut>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}

            {(showRecents || (res && (res.cases.length || res.sources.length))) ? (
              <CommandSeparator />
            ) : null}

            {/* Quick actions (filtered by the local substring match). The group renders
                only when one of them matches, so a query never leaves an empty heading. */}
            {showActions ? (
              <CommandGroup heading="Actions">
                {matchNewChat ? (
                  <CommandItem value="action-new-chat" onSelect={() => go('chat', 'Workspace', { newChat: true })}>
                    <MessageSquarePlus aria-hidden />
                    <span>New chat</span>
                  </CommandItem>
                ) : null}
                {matchTheme ? (
                  <CommandItem
                    value="action-toggle-theme"
                    onSelect={() => {
                      setThemeMode(isDark ? 'light' : 'dark');
                      onOpenChange(false);
                    }}
                  >
                    {isDark ? <Sun aria-hidden /> : <Moon aria-hidden />}
                    <span>{isDark ? 'Switch to light mode' : 'Switch to dark mode'}</span>
                  </CommandItem>
                ) : null}
                {matchSettings ? (
                  <CommandItem
                    value="action-go-settings"
                    onSelect={() => go('settings', 'Settings')}
                  >
                    <SettingsIcon aria-hidden />
                    <span>Go to Settings</span>
                  </CommandItem>
                ) : null}
                {matchDemo ? (
                  <CommandItem
                    value="action-enable-demo"
                    onSelect={() => {
                      void api.demo
                        .enable()
                        .then(() => refreshDemo())
                        .catch(() => undefined);
                      onOpenChange(false);
                    }}
                  >
                    <FlaskConical aria-hidden />
                    <span>Enable demo mode</span>
                  </CommandItem>
                ) : null}
              </CommandGroup>
            ) : null}

            {/* Guided tours (Round 21 TOUR): after the actions. Choosing one closes the
                palette, then starts the tour (its host loads first). */}
            {tourMatches.length > 0 ? (
              <CommandGroup heading={TOUR_COPY.panelTitle}>
                {tourMatches.map((entry) => {
                  const resume = tourStateOf(entry.id, username, prefs?.misc?.tours_seen) === 'in-progress';
                  return (
                    <CommandItem
                      key={`tour-${entry.id}`}
                      value={`tour-${entry.id}`}
                      onSelect={() => {
                        onOpenChange(false);
                        void startTour(entry.id, { resume });
                      }}
                    >
                      <Compass aria-hidden />
                      <span>{resume ? resumeTourLabel(entry.title) : takeTourLabel(entry.title)}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}

            {/* Settings sections + setting-level cards (RBAC-filtered, from the lifted
                settings-sections registry and intentionally search-only). Jumps write the FULL hash
                `#/settings?s=<section>&a=<anchor>` via the router's settings sub-target
                path — the deep-link + card highlight survive the hashchange. */}
            {!isDiscoveryState && settingsTargets.length > 0 ? (
              <>
                <CommandSeparator />
                <CommandGroup heading="Settings">
                  {settingsTargets.map((t) => {
                    const Icon = t.icon as LucideIcon;
                    const key = t.anchor ? `set-${t.section}-${t.anchor}` : `set-${t.section}`;
                    return (
                      <CommandItem
                        key={key}
                        value={key}
                        onSelect={() => {
                          pushRecent({ page: 'settings', label: t.label, kind: 'item' });
                          onNavigate('settings', { section: t.section, anchor: t.anchor });
                          onOpenChange(false);
                        }}
                      >
                        <Icon aria-hidden />
                        <span className="truncate">{t.label}</span>
                        {t.anchor ? (
                          <CommandShortcut className="tracking-normal">
                            {t.sectionTitle}
                          </CommandShortcut>
                        ) : null}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </>
            ) : null}

            <CommandSeparator />

            {/* Nav targets (RBAC-filtered rail groups + their children + local match). */}
            {navGroups.map((group) => {
              const items = group.targets.filter(
                (t) =>
                  !leadKeys.has(t.key) &&
                  (!isDiscoveryState || t.depth === 'host') &&
                  localMatch('page', t.label, t.id),
              );
              if (!items.length) return null;
              return (
                <CommandGroup key={`nav-${group.id}`} heading={group.label}>
                  {items.map(navItem)}
                </CommandGroup>
              );
            })}

            {/* Chat entries + chat search: last, so they never take the default Enter
                from a page, action or setting the query names. */}
            <React.Suspense fallback={null}>
              <PaletteSearch query={query} go={go} />
            </React.Suspense>
          </CommandList>
          <div
            className="flex items-center justify-between border-t border-border px-3 py-2 text-xs text-muted-foreground"
            aria-hidden
          >
            <span>
              {isDiscoveryState
                ? 'Type to search every page, setting, case, and source'
                : 'Search results update as you type'}
            </span>
            <span className="hidden items-center gap-2 sm:flex">
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono">Enter</kbd>
              open
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono">Esc</kbd>
              close
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

export default CommandPalette;
