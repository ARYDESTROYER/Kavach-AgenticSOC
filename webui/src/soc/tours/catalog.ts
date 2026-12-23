/**
 * The guided tour catalogue (Round 21 TOUR-D15): the one source of the tour ids, versions,
 * titles, summaries, minutes, pages, views, grants, chaining and search words. The release
 * notes generator and a backend parity test read the same `catalog.json`.
 *
 * Lazy only: imported by the tour host and the entry helpers, never by the entry chunk.
 */
import raw from './catalog.json';
import type { NavOpts } from '@/lib/types';
import type { PageId } from '../nav';
import { pageOpenable, type HasPermission } from '../onboarding';

export type TourId = 'console' | 'case-manager' | 'chat' | 'logs' | 'sources' | 'runbooks' | 'hunts';

export interface TourCatalogEntry {
  id: TourId;
  /** Bumped when a tour changes materially (the Help Center then reads "Updated since you took it"). */
  version: number;
  title: string;
  summary: string;
  minutes: number;
  /** The page the tour runs on, or null for a tour of the whole Console. */
  page: PageId | null;
  /** `list`: the tour needs its page's list view (TOUR-D21). */
  view: 'list' | null;
  /** `resource:action` the viewer needs, the registry `perm` of `page`; null when none. */
  requires: string | null;
  /** The tour offered after this one ("Next tour"). */
  next: TourId | null;
  keywords: readonly string[];
}

interface RawCatalog {
  schema: number;
  tours: TourCatalogEntry[];
}

/** Every tour, in catalogue order. */
export const TOUR_CATALOG: readonly TourCatalogEntry[] = (raw as unknown as RawCatalog).tours;

/** The catalogue entry for `id`, or `undefined` for an id the catalogue does not hold. */
export function tourEntry(id: string | null | undefined): TourCatalogEntry | undefined {
  return id ? TOUR_CATALOG.find((entry) => entry.id === id) : undefined;
}

/** True when `id` names a catalogue tour. */
export function isTourId(id: unknown): id is TourId {
  return typeof id === 'string' && TOUR_CATALOG.some((entry) => entry.id === id);
}

/**
 * True when a viewer may take the tour: its page (when it has one) is one the navigation
 * offers them, and they hold the grant it requires (when it names one).
 */
export function tourAvailable(tour: TourCatalogEntry | TourId | string, has: HasPermission): boolean {
  const entry = typeof tour === 'string' ? tourEntry(tour) : tour;
  if (!entry) return false;
  if (entry.page !== null && !pageOpenable(entry.page, has)) return false;
  if (!entry.requires) return true;
  const [resource, action] = entry.requires.split(':');
  return Boolean(resource && action) && has(resource, action);
}

/**
 * The view rule (TOUR-D21): true when the route is on its page's list view. Runbooks
 * without a runbook open, Sources without a source page open, Hunts on Reports (a selected
 * report or lead keeps the Reports tab and its anchors). True for any other page.
 */
export function onListView(page: PageId, opts: NavOpts | undefined): boolean {
  const o = (opts ?? {}) as Record<string, unknown>;
  if (page === 'runbooks') return !o.id;
  if (page === 'sources') return !o.sourceId;
  if (page === 'hunts') return !o.tab || o.tab === 'reports';
  return true;
}
