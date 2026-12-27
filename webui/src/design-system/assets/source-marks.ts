/**
 * Agentic SOC source-mark assets.
 *
 * These are original, single-colour vector marks drawn for the Console. They are
 * intentionally not downloaded vendor logos: every shape inherits `currentColor`,
 * so it remains legible under the operator's Light, Dark, or System theme and does
 * not introduce a trademark/licensing or remote-asset dependency.
 *
 * Round 21 (SRC 7.1, the logo policy in docs/development/design-system.md): a mark
 * describes a category or a transport, never a vendor; vendor names appear in text
 * only. The ten marks that evoked a vendor's logo were redrawn as category drawings
 * with their ids kept, and every mark keeps its own silhouette. The category marks the
 * presets use live in `category-marks.ts`, a subpath the barrel never re-exports.
 *
 * The geometry is plain serialisable data. A future agent-facing design catalog can
 * expose it without scraping JSX; no MCP/network service is implemented here.
 */

export type SourceMarkCategory =
  | 'siem'
  | 'edr_xdr'
  | 'transport'
  | 'queue'
  | 'object_store'
  | 'file'
  | 'generic';

export interface SourceMarkPath {
  d: string;
  fill?: boolean;
  opacity?: number;
  strokeWidth?: number;
}

export interface SourceMarkCircle {
  cx: number;
  cy: number;
  r: number;
  fill?: boolean;
  opacity?: number;
}

export interface SourceMarkRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rx?: number;
  fill?: boolean;
  opacity?: number;
}

export interface SourceMarkLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  opacity?: number;
}

export interface SourceMarkDefinition {
  /** Stable machine-facing asset id. */
  id: string;
  /** Wire-compatible source type. */
  sourceType: string;
  /** Accessible human name for the custom mark. */
  label: string;
  category: SourceMarkCategory;
  paths?: readonly SourceMarkPath[];
  circles?: readonly SourceMarkCircle[];
  rects?: readonly SourceMarkRect[];
  lines?: readonly SourceMarkLine[];
}

/** The nineteen connector types registered by the built-in runtime today. */
export const BUILTIN_CONNECTOR_SOURCE_TYPES = [
  'elasticsearch',
  'opensearch',
  'wazuh',
  'webhook',
  'hec',
  'syslog',
  'kafka',
  'aws_sqs',
  'aws_kinesis',
  'azure_event_hub',
  'gcp_pubsub',
  'rabbitmq',
  'nats',
  'mqtt',
  'redis_streams',
  's3',
  'gcs',
  'azure_blob',
  'file',
] as const;

/**
 * Complete core SourceType catalog, including reserved native connectors. The
 * reserved marks make future connector activation visually stable on day one.
 */
export const SOURCE_MARK_CATALOG: readonly SourceMarkDefinition[] = [
  {
    id: 'source.elasticsearch.segmented-orbit',
    sourceType: 'elasticsearch',
    label: 'Elasticsearch source',
    category: 'siem',
    // Round 21 (SRC 7.2): three index cards stacked and offset down to the right.
    rects: [{ x: 9, y: 11, width: 12, height: 9, rx: 1.5 }],
    paths: [
      { d: 'M6 14H4.5A1.5 1.5 0 0 1 3 12.5v-6A1.5 1.5 0 0 1 4.5 5h9A1.5 1.5 0 0 1 15 6.5V8' },
      { d: 'M9 17H7.5A1.5 1.5 0 0 1 6 15.5v-6A1.5 1.5 0 0 1 7.5 8h9A1.5 1.5 0 0 1 18 9.5V11' },
      { d: 'M12 14.5h6M12 17h3.5' },
    ],
  },
  {
    id: 'source.opensearch.lens-orbit',
    sourceType: 'opensearch',
    label: 'OpenSearch source',
    category: 'siem',
    paths: [
      { d: 'M15.8 15.8 20 20' },
      { d: 'M7.2 8.4a6 6 0 1 1-.6 6.2' },
      { d: 'M8.5 7.7a4.1 4.1 0 0 1 5.7-.1' },
    ],
  },
  {
    id: 'source.splunk.forward-chevrons',
    sourceType: 'splunk',
    label: 'Splunk source',
    category: 'siem',
    // Round 21 (SRC 7.2, SRC2 review X17): three result bars rising from a baseline, a search
    // over the stored logs. Bars, not lines, so it never reads as the Beats mark's lines and pulse.
    rects: [
      { x: 4.5, y: 13.5, width: 3.5, height: 6, rx: 0.8 },
      { x: 10.25, y: 9, width: 3.5, height: 10.5, rx: 0.8 },
      { x: 16, y: 4.5, width: 3.5, height: 15, rx: 0.8 },
    ],
    lines: [{ x1: 3, y1: 20.5, x2: 21, y2: 20.5 }],
  },
  {
    id: 'source.sentinel.window-shield',
    sourceType: 'sentinel',
    label: 'Microsoft Sentinel source',
    category: 'siem',
    // Round 21 (SRC 7.2): a radar sweep, a quarter circle with two inner arcs, the sweep
    // line and a dot on the outer arc.
    paths: [
      { d: 'M4 4v16h16' },
      { d: 'M4 4a16 16 0 0 1 16 16' },
      { d: 'M4 9.5A10.5 10.5 0 0 1 14.5 20' },
      { d: 'M4 14.5A5.5 5.5 0 0 1 9.5 20' },
      { d: 'M4 20 14.3 9.7' },
    ],
    circles: [{ cx: 15.3, cy: 8.7, r: 1.4, fill: true }],
  },
  {
    id: 'source.qradar.quadrant-radar',
    sourceType: 'qradar',
    label: 'QRadar source',
    category: 'siem',
    paths: [
      { d: 'M12 4a8 8 0 1 0 8 8' },
      { d: 'M12 8a4 4 0 1 0 4 4' },
      { d: 'M12 12 18.5 5.5' },
    ],
    circles: [{ cx: 12, cy: 12, r: 1.1, fill: true }],
  },
  {
    id: 'source.chronicle.time-rings',
    sourceType: 'chronicle',
    label: 'Chronicle source',
    category: 'siem',
    circles: [
      { cx: 12, cy: 12, r: 7.8 },
      { cx: 12, cy: 12, r: 4.2 },
      { cx: 12, cy: 12, r: 1.1, fill: true },
    ],
    lines: [
      { x1: 12, y1: 4.2, x2: 12, y2: 7.8 },
      { x1: 16.2, y1: 12, x2: 19.8, y2: 12 },
    ],
  },
  {
    id: 'source.crowdstrike.falcon-wing',
    sourceType: 'crowdstrike',
    label: 'CrowdStrike source',
    category: 'edr_xdr',
    // Round 21 (SRC 7.2): a portrait tablet with a magnifying lens over its lower corner.
    paths: [
      { d: 'M13.4 18.5H6a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v7.9' },
      { d: 'M8.5 5.5h2' },
    ],
    circles: [{ cx: 16, cy: 16, r: 3.2 }],
    lines: [{ x1: 18.4, y1: 18.4, x2: 21, y2: 21 }],
  },
  {
    id: 'source.sentinelone.single-sentinel',
    sourceType: 'sentinelone',
    label: 'SentinelOne source',
    category: 'edr_xdr',
    // Round 21 (SRC 7.2): a desktop tower with two short bars, a pulse line beside it.
    rects: [{ x: 3.5, y: 3, width: 8, height: 18, rx: 1.5 }],
    lines: [
      { x1: 6, y1: 7, x2: 9, y2: 7 },
      { x1: 6, y1: 10, x2: 9, y2: 10 },
    ],
    circles: [{ cx: 7.5, cy: 17, r: 1, fill: true }],
    paths: [{ d: 'M13.5 13h2l1.5-3.5 2 7 1.5-3.5h1.5' }],
  },
  {
    id: 'source.defender.guard-window',
    sourceType: 'defender',
    label: 'Microsoft Defender source',
    category: 'edr_xdr',
    // Round 21 (SRC 7.2): a laptop and a phone side by side with a check mark above them.
    rects: [
      { x: 3, y: 10.5, width: 10, height: 6.5, rx: 1 },
      { x: 16, y: 9.5, width: 5, height: 10, rx: 1.2 },
    ],
    paths: [
      { d: 'M1.5 19.5h13' },
      { d: 'm8.5 5.5 2.2 2.2 4.3-4.2' },
    ],
  },
  {
    id: 'source.wazuh.triad-shield',
    sourceType: 'wazuh',
    label: 'Wazuh source',
    category: 'edr_xdr',
    // Round 21 (SRC 7.2): two stacked server units with a small eye on the top unit.
    rects: [
      { x: 3, y: 3.5, width: 18, height: 7.5, rx: 1.5 },
      { x: 3, y: 13, width: 18, height: 7.5, rx: 1.5 },
    ],
    paths: [{ d: 'M9 7.25c1.7-2 4.3-2 6 0-1.7 2-4.3 2-6 0z' }],
    circles: [
      { cx: 12, cy: 7.25, r: 0.7, fill: true },
      { cx: 6.5, cy: 16.75, r: 0.9, fill: true },
    ],
    lines: [{ x1: 10, y1: 16.75, x2: 17.5, y2: 16.75 }],
  },
  {
    id: 'source.webhook.link-orbit',
    sourceType: 'webhook',
    label: 'Webhook source',
    category: 'transport',
    paths: [
      { d: 'M8.2 7.2a4 4 0 0 1 6.6 1l1 1' },
      { d: 'M15.8 16.8a4 4 0 0 1-6.6-1l-1-1' },
      { d: 'm9.2 14.8 5.6-5.6' },
    ],
    circles: [
      { cx: 6.2, cy: 6.2, r: 1.4 },
      { cx: 17.8, cy: 17.8, r: 1.4 },
    ],
  },
  {
    id: 'source.hec.collector-gate',
    sourceType: 'hec',
    label: 'HTTP Event Collector source',
    category: 'transport',
    paths: [
      { d: 'M5 5v14' },
      { d: 'M19 5v14' },
      { d: 'm8 8 4 4-4 4' },
      { d: 'M12 12h4' },
    ],
  },
  {
    id: 'source.syslog.terminal-stream',
    sourceType: 'syslog',
    label: 'Syslog source',
    category: 'transport',
    rects: [{ x: 3.5, y: 5, width: 17, height: 14, rx: 2 }],
    paths: [
      { d: 'm7 9 3 3-3 3' },
      { d: 'M12 15h5' },
    ],
  },
  {
    id: 'source.beats.beat-pulse',
    sourceType: 'beats',
    label: 'Elastic Beats source',
    category: 'transport',
    paths: [
      { d: 'M3 12h4l2-5 3 10 2-5h7' },
      { d: 'M5 5.5h14' },
      { d: 'M5 18.5h14' },
    ],
  },
  {
    id: 'source.fluentd.fluid-diamond',
    sourceType: 'fluentd',
    label: 'Fluentd source',
    category: 'transport',
    paths: [
      { d: 'M12 3 20 10.5 12 21 4 10.5z' },
      { d: 'M7.5 10.5 12 15l4.5-4.5L12 6z' },
    ],
  },
  {
    id: 'source.otlp.telemetry-span',
    sourceType: 'otlp',
    label: 'OpenTelemetry source',
    category: 'transport',
    circles: [
      { cx: 5, cy: 12, r: 1.4, fill: true },
      { cx: 12, cy: 6, r: 1.4, fill: true },
      { cx: 19, cy: 12, r: 1.4, fill: true },
      { cx: 12, cy: 18, r: 1.4, fill: true },
    ],
    paths: [{ d: 'm6.4 10.8 4.2-3.6m2.8 0 4.2 3.6m0 2.4-4.2 3.6m-2.8 0-4.2-3.6' }],
  },
  {
    id: 'source.kafka.partition-stream',
    sourceType: 'kafka',
    label: 'Kafka source',
    category: 'queue',
    // Round 21 (SRC 7.2): three parallel lanes with tick marks and an arrow head on the right.
    lines: [
      { x1: 2.5, y1: 6, x2: 16, y2: 6 },
      { x1: 2.5, y1: 12, x2: 18, y2: 12 },
      { x1: 2.5, y1: 18, x2: 16, y2: 18 },
    ],
    paths: [
      { d: 'M6 4.5v3M10 4.5v3M6 10.5v3M12 10.5v3M8 16.5v3M12 16.5v3' },
      { d: 'm18.5 4 3 8-3 8' },
    ],
  },
  {
    id: 'source.pulsar.pulse-rings',
    sourceType: 'pulsar',
    label: 'Apache Pulsar source',
    category: 'queue',
    paths: [
      { d: 'M5 8.5c3.4-3.4 10.6-3.4 14 0' },
      { d: 'M7 12c2.4-2.3 7.6-2.3 10 0' },
      { d: 'M9.5 15.5a3.6 3.6 0 0 1 5 0' },
    ],
    circles: [{ cx: 12, cy: 19, r: 1.2, fill: true }],
  },
  {
    id: 'source.rabbitmq.rabbit-route',
    sourceType: 'rabbitmq',
    label: 'RabbitMQ source',
    category: 'queue',
    // Round 21 (SRC 7.2): a square hub with one line in from the left and two out to the right.
    rects: [{ x: 9, y: 9, width: 6, height: 6, rx: 1 }],
    lines: [{ x1: 2.5, y1: 12, x2: 9, y2: 12 }],
    paths: [{ d: 'M15 10.5 19 6.5h2.5' }, { d: 'm15 13.5 4 4h2.5' }],
  },
  {
    id: 'source.nats.jet-burst',
    sourceType: 'nats',
    label: 'NATS source',
    category: 'queue',
    paths: [
      { d: 'M4 17 8 7l4 10 4-10 4 10' },
      { d: 'M7 20h10' },
    ],
  },
  {
    id: 'source.mqtt.packet-signal',
    sourceType: 'mqtt',
    label: 'MQTT source',
    category: 'queue',
    paths: [
      { d: 'M5 18a13 13 0 0 1 13-13' },
      { d: 'M5 13a8 8 0 0 1 8-8' },
      { d: 'M5 8a3 3 0 0 1 3-3' },
      { d: 'M5 18h4v-4H5z' },
    ],
  },
  {
    id: 'source.redis_streams.layered-stream',
    sourceType: 'redis_streams',
    label: 'Redis Streams source',
    category: 'queue',
    // Round 21 (SRC 7.2): a ribbon of two wavy lines with three dots between them.
    paths: [
      { d: 'M3 7.5c3-2.5 6-2.5 9 0s6 2.5 9 0' },
      { d: 'M3 16.5c3-2.5 6-2.5 9 0s6 2.5 9 0' },
    ],
    circles: [
      { cx: 7.5, cy: 12, r: 1.1, fill: true },
      { cx: 12, cy: 12, r: 1.1, fill: true },
      { cx: 16.5, cy: 12, r: 1.1, fill: true },
    ],
  },
  {
    id: 'source.aws_sqs.queued-brackets',
    sourceType: 'aws_sqs',
    label: 'Amazon SQS source',
    category: 'queue',
    paths: [
      { d: 'M5 5H3v14h2' },
      { d: 'M19 5h2v14h-2' },
      { d: 'M7 8h10M7 12h7M7 16h10' },
    ],
    circles: [{ cx: 17, cy: 12, r: 1, fill: true }],
  },
  {
    id: 'source.aws_kinesis.converging-streams',
    sourceType: 'aws_kinesis',
    label: 'Amazon Kinesis source',
    category: 'queue',
    paths: [
      { d: 'M4 6c5 0 5 6 10 6h6' },
      { d: 'M4 12h5' },
      { d: 'M4 18c5 0 5-6 10-6' },
      { d: 'm17 9 3 3-3 3' },
    ],
  },
  {
    id: 'source.azure_event_hub.radial-hub',
    sourceType: 'azure_event_hub',
    label: 'Azure Event Hubs source',
    category: 'queue',
    circles: [{ cx: 12, cy: 12, r: 3.2 }],
    paths: [
      { d: 'M4 8c2.5-4 5.5-5.5 8-5.5M4 16c2.5 4 5.5 5.5 8 5.5' },
      { d: 'M20 8c-2.5-4-5.5-5.5-8-5.5M20 16c-2.5 4-5.5 5.5-8 5.5' },
    ],
  },
  {
    id: 'source.gcp_pubsub.publish-grid',
    sourceType: 'gcp_pubsub',
    label: 'Google Cloud Pub/Sub source',
    category: 'queue',
    rects: [{ x: 9, y: 9, width: 6, height: 6, rx: 1 }],
    circles: [
      { cx: 5, cy: 5, r: 1.5 },
      { cx: 19, cy: 5, r: 1.5 },
      { cx: 5, cy: 19, r: 1.5 },
      { cx: 19, cy: 19, r: 1.5 },
    ],
    lines: [
      { x1: 6.1, y1: 6.1, x2: 9.2, y2: 9.2 },
      { x1: 17.9, y1: 6.1, x2: 14.8, y2: 9.2 },
      { x1: 6.1, y1: 17.9, x2: 9.2, y2: 14.8 },
      { x1: 17.9, y1: 17.9, x2: 14.8, y2: 14.8 },
    ],
  },
  {
    id: 'source.s3.object-bucket',
    sourceType: 's3',
    label: 'Amazon S3 source',
    category: 'object_store',
    paths: [
      { d: 'M5 7c0-2 14-2 14 0v10c0 2-14 2-14 0z' },
      { d: 'M5 7c0 2 14 2 14 0' },
      { d: 'M5 12c0 2 14 2 14 0' },
    ],
  },
  {
    id: 'source.gcs.cloud-object',
    sourceType: 'gcs',
    label: 'Google Cloud Storage source',
    category: 'object_store',
    paths: [
      { d: 'M7 17.5h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.3 8.4 4.6 4.6 0 0 0 7 17.5z' },
      { d: 'M9 12h6M9 15h4' },
    ],
  },
  {
    id: 'source.azure_blob.faceted-drop',
    sourceType: 'azure_blob',
    label: 'Azure Blob Storage source',
    category: 'object_store',
    paths: [
      { d: 'M12 3c4.2 5.1 6.3 8.8 6.3 11.1a6.3 6.3 0 0 1-12.6 0C5.7 11.8 7.8 8.1 12 3z' },
      { d: 'M8.2 15.5 12 12l3.8 3.5' },
    ],
  },
  {
    id: 'source.file.document-flow',
    sourceType: 'file',
    label: 'File source',
    category: 'file',
    paths: [
      { d: 'M6 3h8l4 4v14H6z' },
      { d: 'M14 3v5h5' },
      { d: 'M9 12h6M9 16h6' },
    ],
  },
  {
    id: 'source.generic.connected-grid',
    sourceType: 'generic',
    label: 'Generic source',
    category: 'generic',
    rects: [
      { x: 4, y: 4, width: 5, height: 5, rx: 1 },
      { x: 15, y: 4, width: 5, height: 5, rx: 1 },
      { x: 9.5, y: 15, width: 5, height: 5, rx: 1 },
    ],
    lines: [
      { x1: 9, y1: 7, x2: 15, y2: 7 },
      { x1: 7, y1: 9, x2: 11.5, y2: 15 },
      { x1: 17, y1: 9, x2: 12.5, y2: 15 },
    ],
  },
] as const;

function bySourceType(catalog: readonly SourceMarkDefinition[]): ReadonlyMap<string, SourceMarkDefinition> {
  return new Map(catalog.map((definition) => [definition.sourceType, definition] as const));
}

/**
 * Built inside pure calls (SRC-D24), so a module that imports this file and never reads
 * the map leaves the catalogue out of its chunk.
 */
export const SOURCE_MARK_BY_TYPE: ReadonlyMap<string, SourceMarkDefinition> = /* @__PURE__ */ bySourceType(SOURCE_MARK_CATALOG);

export const FALLBACK_SOURCE_MARK: SourceMarkDefinition = /* @__PURE__ */ SOURCE_MARK_BY_TYPE.get('generic')!;

