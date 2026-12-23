/**
 * Round 21 (UIG1, SPEC 4.8 and 11.1): the contrast gate measures every fact word on every
 * ground it sits on, and the Case Manager queue rail on the panel and every queue row ground.
 */
import { describe, expect, it } from 'vitest';

import { checkContrast, FACT_WORD_AXES, QUEUE_RAIL_AXES, QUEUE_ROW_GROUNDS } from '../../../scripts/gate-contrast.mjs';

const PANEL_GROUNDS = ['panel', 'panel-hover', 'panel-accent', 'queue hovered row', 'queue open row', 'queue selected row', 'queue selected hovered row'];
const CANVAS_GROUNDS = ['background', 'card', 'popover'];

describe('contrast gate: fact words and the queue rail (Round 21, UIG1)', () => {
  it('measures every fact word on the panel, the hovered and selected washes, the queue\'s hovered, open, selected and selected hovered rows, the canvas, the card and a popover, both themes', () => {
    const { results } = checkContrast();
    const words = results.filter((r) => r.kind === 'fact-word');
    expect(FACT_WORD_AXES).toEqual(['critical', 'high', 'medium', 'low', 'info', 'warning']);
    expect(Object.keys(QUEUE_ROW_GROUNDS)).toEqual(['hovered', 'open', 'selected', 'selected hovered']);
    for (const theme of ['light', 'dark']) {
      for (const axis of FACT_WORD_AXES) {
        for (const ground of PANEL_GROUNDS) {
          const row = words.find((r) => r.theme === theme && r.name === `panel-${axis}-text (fact word) on ${ground}`);
          expect(row, `${theme} ${axis} on ${ground}`).toBeDefined();
          expect(row!.bar).toBe(4.5);
          expect(row!.pass, `${theme} ${axis} on ${ground}: ${row!.ratio}`).toBe(true);
        }
        for (const ground of CANVAS_GROUNDS) {
          const row = words.find((r) => r.theme === theme && r.name === `${axis}-text (fact word) on ${ground}`);
          expect(row, `${theme} ${axis} on ${ground}`).toBeDefined();
          expect(row!.pass, `${theme} ${axis} on ${ground}: ${row!.ratio}`).toBe(true);
        }
      }
    }
    expect(words).toHaveLength(FACT_WORD_AXES.length * (PANEL_GROUNDS.length + CANVAS_GROUNDS.length) * 2);
  });

  it('measures the queue rail on the panel and the four queue row grounds, both themes', () => {
    const { results } = checkContrast();
    const rails = results.filter((r) => r.kind === 'queue-rail');
    expect(QUEUE_RAIL_AXES).toEqual(['critical', 'high']);
    expect(rails).toHaveLength(QUEUE_RAIL_AXES.length * 5 * 2);
    for (const r of rails) {
      expect(r.bar).toBe(3);
      expect(r.pass, `${r.theme} ${r.name}: ${r.ratio}`).toBe(true);
    }
    // The lowest pair the spec measured: light high on the open row, about 3.1:1.
    const lowest = rails.reduce((a, b) => ((a.ratio ?? 0) <= (b.ratio ?? 0) ? a : b));
    expect(lowest.name).toBe('high rail (queue) on queue open row');
    expect(lowest.theme).toBe('light');
  });
});
