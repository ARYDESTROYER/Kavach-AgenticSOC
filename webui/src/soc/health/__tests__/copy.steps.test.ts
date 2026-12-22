/**
 * Round 21 (FIX-D13): the `steps_skipped` note, in the same words as the server's
 * `check_title` and `check_detail` (`engine/health_assess.py`).
 */
import { describe, expect, it } from 'vitest';

import { bindTimeFormat } from '@/soc/appearance';

import { checkDetail, checkTitle } from '../copy';
import { check } from './fixtures';

const t = bindTimeFormat('utc');

describe('the steps_skipped note', () => {
  it('counts one step in the singular and more in the plural', () => {
    expect(checkTitle(check({ id: 'steps_skipped', args: { count: 1 } }), { t })).toBe(
      '1 background step failed and was skipped in the last hour',
    );
    expect(checkTitle(check({ id: 'steps_skipped', args: { count: 1214 } }), { t })).toBe(
      '1,214 background steps failed and were skipped in the last hour',
    );
  });

  it('lists only the steps above zero, in catalogue order, with grouped numbers', () => {
    const args = { count: 1214, event_drain_read: 1200, future_count_read: 0, rule_scope_read: 14 };
    expect(checkDetail(check({ id: 'steps_skipped', args }), { t })).toBe(
      'Work carried on without them. Reading event cases that wait for budget room: 1,200. ' +
        "Listing a source's indices for a rule filter: 14. The backend log has each error.",
    );
  });

  it('reads the example sentence of the specification', () => {
    const args = { count: 12, event_drain_read: 12, future_count_read: 0, rule_scope_read: 0 };
    expect(checkDetail(check({ id: 'steps_skipped', args }), { t })).toBe(
      'Work carried on without them. Reading event cases that wait for budget room: 12. ' +
        'The backend log has each error.',
    );
  });
});
