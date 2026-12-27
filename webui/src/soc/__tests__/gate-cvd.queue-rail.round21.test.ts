/**
 * Round 21 (UIG1-D11, SPEC 4.8 and 11.1): the Critical and High queue rails stay at least
 * ΔE*ab 10 apart under every simulation, and a problem names its own group's floor.
 */
import { describe, expect, it } from 'vitest';

import { checkCvd, RAIL_SETS } from '../../../scripts/gate-cvd.mjs';

describe('CVD gate: the queue rail (Round 21, UIG1)', () => {
  it('the Critical and High rails stay at least 10 apart under every simulation, both themes', () => {
    expect(RAIL_SETS['queue-rail']).toEqual({ tokens: ['--critical', '--high'], floor: 10 });
    const { ok, problems } = checkCvd();
    expect(problems.filter((p) => p.group === 'queue-rail')).toEqual([]);
    expect(ok).toBe(true);
  });

  it('a problem names its group\'s own floor', () => {
    const saved = RAIL_SETS['queue-rail'].floor;
    // Raise the floor above any real separation so every simulation reports the pair.
    RAIL_SETS['queue-rail'].floor = 1000;
    try {
      const { ok, problems } = checkCvd();
      const rail = problems.filter((p) => p.group === 'queue-rail');
      expect(ok).toBe(false);
      // normal, protan, deutan, tritan, in both themes.
      expect(rail).toHaveLength(8);
      for (const p of rail) {
        expect(p.floor).toBe(1000);
        expect(p.de).toBeGreaterThanOrEqual(10);
      }
      // Every other group keeps the JND floor.
      for (const p of problems.filter((q) => q.group !== 'queue-rail')) expect(p.floor).toBe(2.3);
    } finally {
      RAIL_SETS['queue-rail'].floor = saved;
    }
  });
});
