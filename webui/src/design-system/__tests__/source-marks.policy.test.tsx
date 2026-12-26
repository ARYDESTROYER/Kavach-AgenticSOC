/**
 * Round 21 (SRC 7.1 to 7.5, 13.2): the logo policy, held by structure. Vendor logos never
 * ship; a mark describes a category or a transport; every mark keeps its own geometry; the
 * ten marks that evoked a vendor are redrawn with their ids kept; the category marks live
 * apart from the barrel. A rasterised comparison would need a new dependency, so the
 * reviewed mark sheet (docs/research/2026-12-round21/SRC/mark-sheet.html) covers the look.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { PresetCategory } from '@/lib/types';
import * as barrel from '@/design-system';
import { DESIGN_SYSTEM_CATALOG } from '@/design-system/catalog';
import { CategoryMark } from '@/design-system/category-mark';
import { SourceMark } from '@/design-system/source-mark';
import {
  CATEGORY_MARK_BY_KEY,
  CATEGORY_MARK_CATALOG,
  type PresetMarkKey,
} from '@/design-system/assets/category-marks';
import { SOURCE_MARK_CATALOG } from '@/design-system/assets/source-marks';

type Primitive = { kind: string; value: string };

function primitives(mark: {
  paths?: readonly unknown[];
  circles?: readonly unknown[];
  rects?: readonly unknown[];
  lines?: readonly unknown[];
}): Primitive[] {
  return [
    ...(mark.paths ?? []).map((p) => ({ kind: 'path', value: JSON.stringify(p) })),
    ...(mark.circles ?? []).map((p) => ({ kind: 'circle', value: JSON.stringify(p) })),
    ...(mark.rects ?? []).map((p) => ({ kind: 'rect', value: JSON.stringify(p) })),
    ...(mark.lines ?? []).map((p) => ({ kind: 'line', value: JSON.stringify(p) })),
  ];
}

const ALL = [
  ...SOURCE_MARK_CATALOG.map((m) => ({ id: m.id, geometry: primitives(m) })),
  ...CATEGORY_MARK_CATALOG.map((m) => ({ id: m.id, geometry: primitives(m) })),
];

/** The ten marks redrawn in Round 21: the ids are kept, the drawings are new. */
const REDRAWN_IDS = [
  'source.elasticsearch.segmented-orbit',
  'source.sentinel.window-shield',
  'source.splunk.forward-chevrons',
  'source.crowdstrike.falcon-wing',
  'source.sentinelone.single-sentinel',
  'source.defender.guard-window',
  'source.wazuh.triad-shield',
  'source.kafka.partition-stream',
  'source.rabbitmq.rabbit-route',
  'source.redis_streams.layered-stream',
];

/** The old geometry of the ten redraws: each path traced or evoked a vendor's logo. */
const BANNED_PATHS = [
  'M6.4 6.5a7 7 0 0 1 10.2-.8',
  'M5 10.1h9.3a3.7 3.7 0 0 1 3.5 2.5',
  'M6.2 16.9a7 7 0 0 0 10.5.8',
  'M4 5.5 11 4v7H4z',
  'M13 3.6 20 2v9h-7z',
  'M4 13h7v7l-7-1.5z',
  'M13 13h7v9l-7-1.6z',
  'm5 7 5 5-5 5',
  'm11 7 5 5-5 5',
  'M3.5 15.8c4.7-5.7 8.8-8.4 17-10.1-3.4 2.2-5.8 4.2-7.5 6.2',
  'M4.4 18.5c4.4-3.7 7.5-5 13.4-5.5-3.4 1.4-5.5 3-7.2 5.5',
  'M12 3.5 19 7.4v9.2L12 20.5 5 16.6V7.4z',
  'M9 9.2h4.1a2.1 2.1 0 0 1 0 4.2H11a2.1 2.1 0 0 0 0 4.2h4',
  'M12 3 19 6v5.3c0 4.3-2.5 7.3-7 9.7-4.5-2.4-7-5.4-7-9.7V6z',
  'M12 3 20 6.5v5.2c0 4.3-2.8 7.3-8 9.3-5.2-2-8-5-8-9.3V6.5z',
  'm8 9 2 6 2-4 2 4 2-6',
  'M7 10V4.5M11 10V3.5M7 10c-2 1.2-3 3-3 5.2V19h11.5l4.5-4.5-3-3H13',
  'm4 8 8-4 8 4-8 4z',
];

const PRESET_KEYS: PresetMarkKey[] = [
  'firewall',
  'endpoint',
  'identity',
  'cloud_audit',
  'threat_finding',
  'ids',
  'network_monitor',
  'host_events',
  'structured_log',
  'log_pipeline',
];

// The server's preset categories and the mark keys are one list (a type-level check).
const SAME_KEYS: [PresetCategory] extends [PresetMarkKey] ? ([PresetMarkKey] extends [PresetCategory] ? true : false) : false = true;

describe('source and category marks (logo policy)', () => {
  it('holds 31 source marks and 10 category marks', () => {
    expect(SAME_KEYS).toBe(true);
    expect(SOURCE_MARK_CATALOG).toHaveLength(31);
    expect(CATEGORY_MARK_CATALOG).toHaveLength(10);
  });

  it('keeps every id unique and every geometry unique across both catalogues', () => {
    const ids = ALL.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    const shapes = ALL.map((m) => JSON.stringify(m.geometry));
    expect(new Set(shapes).size).toBe(shapes.length);
  });

  it('lets no two marks share more than half of their primitives', () => {
    const offenders: string[] = [];
    for (let i = 0; i < ALL.length; i += 1) {
      for (let j = i + 1; j < ALL.length; j += 1) {
        const a = new Set(ALL[i].geometry.map((p) => `${p.kind}:${p.value}`));
        const b = ALL[j].geometry.map((p) => `${p.kind}:${p.value}`);
        const shared = b.filter((x) => a.has(x)).length;
        const smaller = Math.min(a.size, b.length);
        if (shared * 2 > smaller) offenders.push(`${ALL[i].id} and ${ALL[j].id} share ${shared}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the ids of the ten redrawn marks and none of their old geometry', () => {
    const ids = new Set(SOURCE_MARK_CATALOG.map((m) => m.id));
    for (const id of REDRAWN_IDS) expect(ids.has(id), id).toBe(true);
    const every = [...SOURCE_MARK_CATALOG, ...CATEGORY_MARK_CATALOG].flatMap((m) => (m.paths ?? []).map((p) => p.d));
    for (const d of BANNED_PATHS) expect(every, d).not.toContain(d);
  });

  it('draws no text and no letterform element in any mark', () => {
    for (const mark of SOURCE_MARK_CATALOG) {
      const { container, unmount } = render(<SourceMark sourceType={mark.sourceType} />);
      expect(container.querySelector('text, tspan, textPath, image, foreignObject')).toBeNull();
      unmount();
    }
    for (const key of PRESET_KEYS) {
      const { container, unmount } = render(<CategoryMark category={key} />);
      expect(container.querySelector('text, tspan, textPath, image, foreignObject')).toBeNull();
      unmount();
    }
  });

  it('gives every preset category a mark, and CategoryMark renders its id', () => {
    for (const key of PRESET_KEYS) expect(CATEGORY_MARK_BY_KEY.get(key)?.key).toBe(key);
    const { container, rerender } = render(<CategoryMark category="firewall" />);
    const svg = container.querySelector('svg') as SVGSVGElement;
    expect(svg).toHaveAttribute('data-category-mark', 'category.firewall.brick-wall');
    expect(svg).toHaveAttribute('role', 'img');
    expect(svg).toHaveAttribute('aria-label', 'Firewall');
    rerender(<CategoryMark category="ids" decorative />);
    const decorative = container.querySelector('svg') as SVGSVGElement;
    expect(decorative).toHaveAttribute('aria-hidden', 'true');
    expect(decorative).not.toHaveAttribute('role');
    rerender(<CategoryMark category={'unknown' as PresetMarkKey} />);
    expect(container.querySelector('svg')).toBeNull();
  });

  it('lists the category marks under categoryAssets and leaves assets as the source marks', () => {
    expect(DESIGN_SYSTEM_CATALOG.assets).toBe(SOURCE_MARK_CATALOG);
    expect(DESIGN_SYSTEM_CATALOG.categoryAssets).toBe(CATEGORY_MARK_CATALOG);
    expect(DESIGN_SYSTEM_CATALOG.components.map((c) => c.id)).toContain('asset.category-mark');
    expect(() => JSON.stringify(DESIGN_SYSTEM_CATALOG)).not.toThrow();
  });

  it('keeps CategoryMark and its catalogue out of the barrel', () => {
    expect('CategoryMark' in barrel).toBe(false);
    expect('CATEGORY_MARK_CATALOG' in barrel).toBe(false);
    expect('CATEGORY_MARK_BY_KEY' in barrel).toBe(false);
    const index = readFileSync(path.resolve(__dirname, '../index.ts'), 'utf8');
    expect(index).not.toMatch(/category-mark/);
  });

  it('builds both catalogue maps inside pure calls (SRC-D24)', () => {
    const source = readFileSync(path.resolve(__dirname, '../assets/source-marks.ts'), 'utf8');
    const category = readFileSync(path.resolve(__dirname, '../assets/category-marks.ts'), 'utf8');
    expect(source).toMatch(/SOURCE_MARK_BY_TYPE[^=]*= \/\* @__PURE__ \*\//);
    expect(source).toMatch(/FALLBACK_SOURCE_MARK[^=]*= \/\* @__PURE__ \*\//);
    expect(category).toMatch(/CATEGORY_MARK_BY_KEY[^=]*= \/\* @__PURE__ \*\//);
    expect(source).not.toMatch(/^export const \w+ = new Map/m);
  });
});
