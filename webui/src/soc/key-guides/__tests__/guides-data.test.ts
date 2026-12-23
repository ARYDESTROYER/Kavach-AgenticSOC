import { describe, expect, it } from 'vitest';

import rawGuides from '../guides.gen.json';
import rawIndex from '../guide-index.gen.json';
import type { KeyGuideIndexFile, KeyGuidesFile } from '../types';

const guides = rawGuides as KeyGuidesFile;
const index = rawIndex as KeyGuideIndexFile;

describe('the generated key guide data (KGD SPEC 5.5)', () => {
  it('both files carry schema 1 and name their generator', () => {
    for (const file of [guides, index]) {
      expect(file.schema).toBe(1);
      expect(file.generator).toBe('scripts/build_key_guides.py');
    }
  });

  it('every index guide exists, with the same title and Help Center path', () => {
    const byId = new Map(guides.guides.map((g) => [g.id, g]));
    for (const entry of index.entries) {
      const guide = byId.get(entry.guide);
      expect(guide, entry.guide).toBeDefined();
      expect(entry.title).toBe(guide?.title);
      expect(entry.help).toBe(guide?.help);
    }
  });

  it('images sit under assets/guides/ with their sizes, help paths under the two pages', () => {
    for (const guide of guides.guides) {
      expect(guide.help).toMatch(/^(sources|administration)\/keys\/#[a-z0-9-]+$/);
      expect(guide.verified_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const see of guide.see) expect(see.help).toMatch(/^(sources|administration)\/keys\/#/);
      for (const step of guide.steps) {
        if (!step.figure) continue;
        for (const image of [step.figure.light, step.figure.dark]) {
          expect(image.src.startsWith('assets/guides/')).toBe(true);
          expect(image.width).toBeGreaterThan(0);
          expect(image.height).toBeGreaterThan(0);
        }
        expect(['schematic', 'console']).toContain(step.figure.kind);
      }
      for (const link of guide.links) expect(link.href.startsWith('https://')).toBe(true);
    }
  });
});
