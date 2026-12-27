/**
 * The guided tour catalogue's contract (Round 21 TOUR SPEC 5.3, TOUR-D15).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { FEATURES } from '../../registry';
import { isPageId } from '../../nav';
import { isTourId, onListView, TOUR_CATALOG, tourEntry } from '../catalog';

const RAW = readFileSync(path.resolve(__dirname, '..', 'catalog.json'), 'utf8');

/** The registry `perm` of a page, as `resource:action`, or null. */
function registryPerm(page: string): string | null {
  for (const item of FEATURES) {
    const child = item.children?.find((c) => c.id === page);
    if (child) return child.perm ? `${child.perm.resource}:${child.perm.action}` : item.perm ? `${item.perm.resource}:${item.perm.action}` : null;
    if (item.id === page) return item.perm ? `${item.perm.resource}:${item.perm.action}` : null;
  }
  throw new Error(`no registry entry for ${page}`);
}

describe('catalog.json', () => {
  it('holds the seven tours of the round, in order', () => {
    expect(JSON.parse(RAW).schema).toBe(1);
    expect(TOUR_CATALOG.map((t) => t.id)).toEqual(['console', 'case-manager', 'chat', 'logs', 'sources', 'runbooks', 'hunts']);
  });

  it('keeps each field inside its rule', () => {
    const ids = new Set<string>();
    for (const t of TOUR_CATALOG) {
      expect(t.id).toMatch(/^[a-z][a-z-]{1,23}$/);
      expect(ids.has(t.id)).toBe(false);
      ids.add(t.id);
      expect(Number.isInteger(t.version) && t.version >= 1 && t.version <= 999).toBe(true);
      expect(t.title.length).toBeLessThanOrEqual(48);
      expect(t.summary.length).toBeLessThanOrEqual(120);
      expect(t.summary).not.toContain("'");
      expect(t.title).not.toContain("'");
      expect(Number.isInteger(t.minutes) && t.minutes >= 1 && t.minutes <= 5).toBe(true);
      expect(t.page === null || isPageId(t.page)).toBe(true);
      expect(t.view === null || t.view === 'list').toBe(true);
      if (t.view === 'list') expect(t.page).not.toBeNull();
      if (t.next !== null) {
        expect(isTourId(t.next)).toBe(true);
        expect(t.next).not.toBe(t.id);
      }
      for (const word of t.keywords) expect(word).toBe(word.toLowerCase());
    }
  });

  it('requires exactly the registry grant of its page', () => {
    for (const t of TOUR_CATALOG) {
      expect(t.requires).toBe(t.page === null ? null : registryPerm(t.page));
    }
  });

  it('writes the apostrophe as U+2019 and never a dash', () => {
    expect(RAW).toContain('\u2019');
    expect(RAW).not.toMatch(/[\u2013\u2014]/);
  });

  it('finds an entry by id and refuses an unknown one', () => {
    expect(tourEntry('logs')?.title).toBe('Search logs');
    expect(tourEntry('nope')).toBeUndefined();
    expect(tourEntry(null)).toBeUndefined();
    expect(isTourId('hunts')).toBe(true);
    expect(isTourId('Hunts')).toBe(false);
  });
});

describe('the Help Center page (docs/getting-started/tours.md)', () => {
  const page = readFileSync(path.resolve(__dirname, '..', '..', '..', '..', '..', 'docs', 'getting-started', 'tours.md'), 'utf8');

  it('names every tour of the catalogue by its title', () => {
    for (const t of TOUR_CATALOG) expect(page, t.title).toContain(`**${t.title}**`);
  });

  it('says where the offer switch is (W13)', () => {
    expect(page).toContain('**Offer guided tours**');
    expect(page).toContain('**Settings**, **Account**, **Appearance**');
  });
});

describe('onListView', () => {
  it('reads the list view of runbooks, sources and hunts', () => {
    expect(onListView('runbooks', undefined)).toBe(true);
    expect(onListView('runbooks', { id: 'phishing' })).toBe(false);
    expect(onListView('sources', {})).toBe(true);
    expect(onListView('sources', { sourceId: 'src-1', tab: 'test' })).toBe(false);
    expect(onListView('hunts', undefined)).toBe(true);
    expect(onListView('hunts', { tab: 'reports', run: 'r1', lead: 'abcdef0123456789' })).toBe(true);
    expect(onListView('hunts', { tab: 'leads' })).toBe(false);
    expect(onListView('hunts', { tab: 'schedule' })).toBe(false);
  });

  it('is true for any other page', () => {
    expect(onListView('case_manager', { caseId: 'case-1' })).toBe(true);
    expect(onListView('logs', { q: 'host:a' })).toBe(true);
  });
});
