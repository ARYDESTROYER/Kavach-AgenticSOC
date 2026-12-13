/**
 * Round 19 (UIX SPEC 5.3, D43): the contrast gate measures `SeverityWord`'s band words
 * (the re-pointed `--panel-<band>-text` tokens) on a hovered table row and on the selected
 * wash, in both themes, at AA text contrast.
 */
import { describe, expect, it } from 'vitest';

import { checkContrast, SEVERITY_WORD_AXES } from '../../../scripts/gate-contrast.mjs';

describe('contrast gate: the severity word', () => {
  const { results } = checkContrast();
  const words = results.filter((r) => r.kind === 'severity-word');

  it('measures every band on the hovered row and the selected wash, both themes', () => {
    expect(SEVERITY_WORD_AXES).toEqual(['critical', 'high', 'medium', 'low', 'info']);
    expect(words).toHaveLength(SEVERITY_WORD_AXES.length * 2 * 2);
    for (const theme of ['light', 'dark']) {
      for (const axis of SEVERITY_WORD_AXES) {
        for (const ground of ['panel-hover', 'panel-accent']) {
          const r = words.find((w) => w.theme === theme && w.name === `panel-${axis}-text (severity word) on ${ground}`);
          expect(r, `${theme} ${axis} ${ground}`).toBeDefined();
          expect(r!.bar).toBe(4.5);
          expect(r!.pass, `${theme} ${axis} on ${ground}: ${r!.ratio}`).toBe(true);
        }
      }
    }
  });
});
