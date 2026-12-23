/**
 * Agentic SOC category marks (Round 21, SRC 7.3): one original drawing per preset category,
 * for the vendor presets of the Add a source catalogue and Browse connectors.
 *
 * The logo policy (docs/development/design-system.md, "Source identity assets") holds here:
 * a mark describes a category, never a vendor; two presets in one category share its mark;
 * no letterforms and no shape that traces a vendor logo; every mark has its own silhouette,
 * different from every source mark too. Vendor and product names appear in text only.
 *
 * A subpath of its own: `@/design-system/category-mark` renders these, and the barrel never
 * re-exports either module, so the catalogue never reaches the entry chunk (SRC-D24). The
 * map is built inside a pure call for the same reason.
 */
import type { SourceMarkCircle, SourceMarkLine, SourceMarkPath, SourceMarkRect } from './source-marks';

/** The ten preset categories, the same keys as the server's `PresetCategory`. */
export type PresetMarkKey =
  | 'firewall'
  | 'endpoint'
  | 'identity'
  | 'cloud_audit'
  | 'threat_finding'
  | 'ids'
  | 'network_monitor'
  | 'host_events'
  | 'structured_log'
  | 'log_pipeline';

export interface CategoryMarkDefinition {
  /** Stable machine-facing asset id. */
  id: string;
  /** The preset category this mark draws. */
  key: PresetMarkKey;
  /** Accessible name of the mark. */
  label: string;
  paths?: readonly SourceMarkPath[];
  circles?: readonly SourceMarkCircle[];
  rects?: readonly SourceMarkRect[];
  lines?: readonly SourceMarkLine[];
}

export const CATEGORY_MARK_CATALOG: readonly CategoryMarkDefinition[] = [
  {
    id: 'category.firewall.brick-wall',
    key: 'firewall',
    label: 'Firewall',
    // A wall of three courses of bricks in a running bond.
    rects: [{ x: 3, y: 5, width: 18, height: 14, rx: 1 }],
    paths: [{ d: 'M3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19' }],
  },
  {
    id: 'category.endpoint.device-dot',
    key: 'endpoint',
    label: 'Endpoint',
    // A laptop with a status dot on its screen (the only single laptop).
    rects: [{ x: 4.5, y: 5, width: 15, height: 10, rx: 1.2 }],
    paths: [{ d: 'M4.5 15 2.5 19h19l-2-4' }],
    circles: [{ cx: 16, cy: 8.5, r: 1.3, fill: true }],
  },
  {
    id: 'category.identity.person-card',
    key: 'identity',
    label: 'Identity and sign-in',
    // A person, head and shoulders, inside a card.
    rects: [{ x: 3, y: 4, width: 18, height: 16, rx: 2 }],
    circles: [{ cx: 12, cy: 10, r: 2.6 }],
    paths: [{ d: 'M7.5 17a4.5 4.5 0 0 1 9 0' }],
  },
  {
    id: 'category.cloud_audit.cloud-check',
    key: 'cloud_audit',
    label: 'Cloud audit',
    // A small cloud with a round check badge on its lower right, so it never reads as the
    // storage cloud of the Google Cloud Storage mark.
    paths: [
      { d: 'M6.5 14h5.5a3.2 3.2 0 0 0 .5-6.37A4.4 4.4 0 0 0 4.1 7.5 3.3 3.3 0 0 0 6.5 14z' },
      { d: 'm14.4 16.6 1.6 1.6 3-3' },
    ],
    circles: [{ cx: 16.6, cy: 16.6, r: 4.4 }],
  },
  {
    id: 'category.threat_finding.flag',
    key: 'threat_finding',
    label: 'Threat finding',
    // A flag on a pole.
    lines: [{ x1: 5, y1: 3, x2: 5, y2: 21 }],
    paths: [{ d: 'M5 4h13l-3 4.5 3 4.5H5' }],
  },
  {
    id: 'category.ids.tripwire',
    key: 'ids',
    label: 'Network detection',
    // A tripwire between two posts with a warning triangle above its centre.
    paths: [
      { d: 'M3 19h18M3 16.5v5M21 16.5v5' },
      { d: 'M12 4 18 14.5H6z' },
      { d: 'M12 8v3' },
    ],
    circles: [{ cx: 12, cy: 12.7, r: 0.7, fill: true }],
  },
  {
    id: 'category.network_monitor.lens-arrows',
    key: 'network_monitor',
    label: 'Network monitoring',
    // A small magnifying lens over a wide two-way arrow.
    circles: [{ cx: 10, cy: 8, r: 4.2 }],
    lines: [{ x1: 13, y1: 11, x2: 15.8, y2: 13.8 }],
    paths: [
      { d: 'M3 18.5h18' },
      { d: 'm5.5 16-2.5 2.5L5.5 21' },
      { d: 'm18.5 16 2.5 2.5-2.5 2.5' },
    ],
  },
  {
    id: 'category.host_events.monitor-list',
    key: 'host_events',
    label: 'Operating system events',
    // A monitor on a stand showing two list lines (the only monitor).
    rects: [{ x: 3, y: 4, width: 18, height: 12, rx: 1.5 }],
    paths: [
      { d: 'M12 16v4M8 20h8' },
      { d: 'M7 8.5h10M7 12h6' },
    ],
  },
  {
    id: 'category.structured_log.key-value',
    key: 'structured_log',
    label: 'Standard log format',
    // Three pairs of a short key and a long value, with no page outline (a page would read
    // as the File mark's document).
    rects: [
      { x: 3, y: 5.5, width: 5, height: 3, rx: 1 },
      { x: 3, y: 10.5, width: 5, height: 3, rx: 1 },
      { x: 3, y: 15.5, width: 5, height: 3, rx: 1 },
    ],
    lines: [
      { x1: 11, y1: 7, x2: 21, y2: 7 },
      { x1: 11, y1: 12, x2: 18.5, y2: 12 },
      { x1: 11, y1: 17, x2: 20, y2: 17 },
    ],
  },
  {
    id: 'category.log_pipeline.merge-arrow',
    key: 'log_pipeline',
    label: 'Log pipeline',
    // Three short lines on the left enter a funnel that leads into one arrow on the right.
    // Straight lines and a funnel, so it never reads as the Kinesis mark's curves, and the
    // lines stop short of the funnel, so no letterform appears.
    lines: [
      { x1: 2.5, y1: 7, x2: 5.5, y2: 7 },
      { x1: 2.5, y1: 12, x2: 5.5, y2: 12 },
      { x1: 2.5, y1: 17, x2: 5.5, y2: 17 },
      { x1: 13, y1: 12, x2: 20.5, y2: 12 },
    ],
    paths: [{ d: 'M7.5 4.5 13 9.5v5l-5.5 5z' }, { d: 'm17.5 9 3 3-3 3' }],
  },
] as const;

function byKey(catalog: readonly CategoryMarkDefinition[]): ReadonlyMap<PresetMarkKey, CategoryMarkDefinition> {
  return new Map(catalog.map((definition) => [definition.key, definition] as const));
}

export const CATEGORY_MARK_BY_KEY: ReadonlyMap<PresetMarkKey, CategoryMarkDefinition> = /* @__PURE__ */ byKey(CATEGORY_MARK_CATALOG);
