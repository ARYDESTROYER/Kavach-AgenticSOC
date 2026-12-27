/**
 * The route fallback's label (Round 21, UIL-D4): the page as a reader reads it inside
 * "Loading …", a product name kept as written, anything else lower-cased.
 */
import { describe, expect, it } from 'vitest';

import { PAGE_IDS, routeLoadingLabel, type PageId } from '@/soc/nav';

describe('routeLoadingLabel', () => {
  it('every page id has a label', () => {
    for (const page of PAGE_IDS) {
      const label = routeLoadingLabel(page);
      expect(label.trim().length, page).toBeGreaterThan(0);
      // No label's first word is an acronym the rule would lower-case ("rBAC").
      const first = label.split(/\s+/)[0];
      expect(/^[a-z][A-Z]/.test(first), `${page}: ${label}`).toBe(false);
    }
  });

  it('keeps product names, lower-cases the rest', () => {
    const table: Array<[PageId, string]> = [
      ['cases', 'cases'],
      ['overview', 'Cyber Defence Center'],
      ['chat', 'chat'],
      ['inbox', 'inbox'],
      ['case_manager', 'Case Manager'],
      ['docs', 'Help Center'],
      ['whats_new', "what's new"],
      ['batchjobs', 'jobs'],
      ['memory', 'operator memory'],
    ];
    for (const [page, label] of table) expect(routeLoadingLabel(page), page).toBe(label);
  });
});
