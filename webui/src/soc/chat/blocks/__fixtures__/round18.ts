/**
 * Round 18 (LOGQ SPEC §6, BLOCKS amendment 40) block fixtures: an entity answer's
 * per-source query with its Query DSL, and its "Matching events" table with each row's
 * raw event reference. Synthetic values only (RFC 5737 addresses).
 */
export const ENTITY_OPEN_IN = {
  page: 'logs',
  opts: {
    from: '2026-12-01T10:00:00.000Z',
    to: '2026-12-08T10:00:00.000Z',
    sourceId: 'demo-elastic',
    logEntity: '198.51.100.77',
    logEntityKind: 'ip',
  },
} as const;

export const ENTITY_DSL = JSON.stringify({
  size: 0,
  track_total_hits: true,
  query: {
    bool: {
      filter: [
        {
          bool: {
            should: [{ term: { 'source.ip': '198.51.100.77' } }, { term: { 'destination.ip': '198.51.100.77' } }],
            minimum_should_match: 1,
          },
        },
      ],
    },
  },
});

export const ENTITY_QUERY_RAW = {
  id: 'entity-query',
  type: 'query',
  title: 'Query',
  provenance: 'source',
  artifact_kind: 'query',
  allowed_views: ['query'],
  open_in: ENTITY_OPEN_IN,
  language: 'kql',
  query: '(source.ip : "198.51.100.77" or destination.ip : "198.51.100.77")',
  source_name: 'Elasticsearch (ECS logs)',
  hits: 12,
  dsl: ENTITY_DSL,
  source_id: 'demo-elastic',
} as const;

export const ENTITY_TABLE_RAW = {
  id: 'entity-events',
  type: 'table',
  title: 'Matching events',
  provenance: 'source',
  artifact_kind: 'table',
  allowed_views: ['table'],
  columns: [
    { key: 'ts', label: 'Time', type: 'time' },
    { key: 'matched_as', label: 'Matched as', type: 'text' },
    { key: 'ip', label: 'Source IP', type: 'entity', untrusted: true },
    { key: 'dest_ip', label: 'Dest IP', type: 'entity', untrusted: true },
    { key: 'dest_port', label: 'Port', type: 'text', align: 'right', untrusted: true },
    { key: 'host', label: 'Host', type: 'entity', untrusted: true },
    { key: 'message', label: 'Message', type: 'text', untrusted: true },
  ],
  rows: [
    ['2026-12-07T19:19:26Z', 'Destination', '10.20.1.23', '198.51.100.77', '443', 'appsrv02', 'Beacon 6 from appsrv02'],
    ['2026-12-07T19:18:56Z', 'Destination', '10.20.1.23', '198.51.100.77', '443', 'appsrv02', 'Beacon 5 from appsrv02'],
    ['2026-12-07T17:16:56Z', 'Source, Client', '198.51.100.77', '10.80.0.10', '443', 'web-portal', '<b>GET /login 404</b>'],
  ],
  event_refs: [
    { source_id: 'demo-elastic', id: 'demo-es-0007', index: 'logs-demo-ecs-2026.12.07' },
    { source_id: 'demo-elastic', id: 'demo-es-0006', index: 'logs-demo-ecs-2026.12.07' },
    null,
  ],
} as const;
