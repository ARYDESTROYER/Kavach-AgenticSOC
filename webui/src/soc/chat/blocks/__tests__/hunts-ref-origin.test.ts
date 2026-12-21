/**
 * Review of the Round 20 integration (CX-5, DEMO-2).
 *
 * CX-5: the daily event review's answer opens its report. Its table carries an `open_in` ref
 * to the Hunts page with the report's `run` (and a lead table its tab), the router's `hunts`
 * keys; the chat block schema accepted neither, so "Open in Hunts" was dropped.
 * DEMO-2: a case lookup filtered by where its cases were opened from names the filter in the
 * run log as the case card words it ("Opened from: Event logs"), never the engine value.
 */
import { describe, expect, it } from 'vitest';

import { paramKeyLabel, paramValue } from '@/soc/chat/message/format';
import { parseInternalRef } from '../schema';

describe('a Hunts ref (CX-5)', () => {
  it('opens one report and one lead, checked as the router checks them', () => {
    expect(parseInternalRef({ page: 'hunts', opts: { run: 'hunt-0123456789ab' } })).toEqual({
      page: 'hunts',
      opts: { run: 'hunt-0123456789ab' },
    });
    expect(parseInternalRef({ page: 'hunts', opts: { tab: 'leads', run: 'hunt-0123456789ab', lead: 'hunt-0123456789ab.00112233aabbccdd' } })).toEqual({
      page: 'hunts',
      opts: { tab: 'leads', run: 'hunt-0123456789ab', lead: 'hunt-0123456789ab.00112233aabbccdd' },
    });
  });

  it('refuses an id the router would refuse', () => {
    expect(parseInternalRef({ page: 'hunts', opts: { run: 'hunt 1' } })).toBeNull();
    expect(parseInternalRef({ page: 'hunts', opts: { lead: '../x' } })).toBeNull();
    expect(parseInternalRef({ page: 'hunts', opts: { run: 7 } })).toBeNull();
  });
});

describe('the origin filter in the run log (DEMO-2)', () => {
  it('reads as the case card words it', () => {
    expect(paramKeyLabel('origin')).toBe('Opened from');
    expect(paramValue('event', 'origin')).toBe('Event logs');
    expect(paramValue('alert', 'origin')).toBe('Alerts');
    expect(paramValue('unknown', 'origin')).toBe('Not known');
  });
});
