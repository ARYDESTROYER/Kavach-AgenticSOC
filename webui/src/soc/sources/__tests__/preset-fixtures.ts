/**
 * Round 21 SRC part 2: shared preset fixtures for the Console tests, shaped like the presets the
 * backend ships (`GET /api/connectors`). Values are synthetic; addresses are documentation ranges.
 */
import type { ConnectorManifest, ConnectorPreset } from '@/lib/types';

export const FORTIGATE: ConnectorPreset = {
  id: 'fortinet-fortigate-cef',
  name: 'Fortinet FortiGate (CEF)',
  vendor: 'Fortinet',
  category: 'firewall',
  base_type: 'syslog',
  summary: 'FortiGate logs in CEF over syslog, with the time read from each log.',
  capability: 'partly_mapped',
  unmapped_note: 'The rule is the last five digits of the log ID.',
  keywords: ['fortinet', 'fortigate', 'fortios', 'firewall', 'cef'],
  config: { protocol: 'tcp', port: 5515, framing: 'auto', format_hint: 'cef' },
  field_mapping: {},
  severity_scale_max: 8,
  role: 'events',
  data_view_pattern: null,
  evidence_fields_extra: [],
  steps: ['Open the FortiGate CLI and run `config log syslogd setting`.', 'Run `set format cef`, then `end`.'],
  warnings: ['FortiOS 8.0 adds a custom log format. Keep CEF for this preset.'],
  sample: '<189>Dec 22 10:00:00 fgt1 CEF: 0|Fortinet|Fortigate|v7.4.4|16384|utm:ips signature dropped|7|src=198.51.100.7 dst=192.0.2.5',
  sample_content_type: null,
  links: [{ label: 'config log syslogd setting', href: 'https://docs.fortinet.com/document/fortigate/7.4.1/cli-reference', publisher: 'Fortinet documentation' }],
  verified_on: '2026-12-22',
  verified_against: 'FortiOS 7.4.1 CLI reference',
};

export const SURICATA: ConnectorPreset = {
  ...FORTIGATE,
  id: 'suricata-eve-http',
  name: 'Suricata EVE JSON (HTTP)',
  vendor: 'OISF',
  category: 'ids',
  base_type: 'webhook',
  summary: 'Suricata alerts and events as EVE JSON lines.',
  capability: 'fields_mapped',
  keywords: ['suricata', 'eve', 'ids'],
  config: { auth_mode: 'bearer', format_hint: 'ndjson', severity_value_map: { '1': 75, '2': 50, '*': 10 } },
  severity_scale_max: null,
  role: 'events',
  steps: ['Send EVE JSON lines to the receiver.'],
  warnings: [],
  sample: '{"timestamp":"2026-12-22T10:00:00Z","event_type":"alert","src_ip":"198.51.100.7","alert":{"severity":1,"signature":"Example"}}',
  sample_content_type: 'application/x-ndjson',
  links: [],
};

export const WINDOWS: ConnectorPreset = {
  ...FORTIGATE,
  id: 'windows-security-elastic',
  name: 'Windows Security events (Elastic)',
  vendor: 'Microsoft',
  category: 'host_events',
  base_type: 'elasticsearch',
  summary: 'Windows Security channel events read from Elasticsearch.',
  capability: 'partly_mapped',
  keywords: ['windows', 'winlogbeat', 'security'],
  config: {},
  severity_scale_max: null,
  role: 'events',
  data_view_pattern: 'logs-system.security-*,winlogbeat-*',
  steps: ['Ship the Security channel with Winlogbeat or Elastic Agent.'],
  warnings: [],
  sample: '',
  links: [],
};

export const SYSLOG: ConnectorManifest = {
  source_type: 'syslog',
  display_name: 'Syslog',
  category: 'transport',
  ingest_modes: ['push_syslog', 'push_socket'],
  description: 'Receive syslog over UDP, TCP or TLS. Reads RFC 5424, RFC 3164, CEF and LEEF.',
  auth_fields: [],
  config_fields: [
    { key: 'bind_host', label: 'Listen address', type: 'string', default: '0.0.0.0' },
    { key: 'port', label: 'Port', type: 'int', default: 514 },
    { key: 'protocol', label: 'Protocol', type: 'select', default: 'udp', options: ['udp', 'tcp', 'tls'] },
    { key: 'format_hint', label: 'Format', type: 'select', default: 'auto', options: ['auto', 'syslog5424', 'syslog3164', 'cef', 'leef', 'kv'] },
  ],
  presets: [FORTIGATE],
} as unknown as ConnectorManifest;

export const WEBHOOK: ConnectorManifest = {
  source_type: 'webhook',
  display_name: 'Generic Webhook',
  category: 'transport',
  ingest_modes: ['push_http'],
  description: 'Receive JSON over HTTPS. One record or many per request.',
  auth_fields: [],
  config_fields: [{ key: 'format_hint', label: 'Format', type: 'select', default: 'auto', options: ['auto', 'json', 'ndjson'] }],
  presets: [SURICATA],
} as unknown as ConnectorManifest;

export const ELASTIC: ConnectorManifest = {
  source_type: 'elasticsearch',
  display_name: 'Elasticsearch / ELK',
  category: 'siem',
  ingest_modes: ['pull'],
  description: 'Poll a read-only Elasticsearch index pattern. Uses the read-only key.',
  auth_fields: [
    { key: 'es_url', label: 'Elasticsearch URL', type: 'string', required: true },
    { key: 'es_api_key', label: 'API key (read-only)', type: 'password', secret: true },
  ],
  config_fields: [{ key: 'data_view_pattern', label: 'Log index pattern', type: 'string', required: true, default: 'all-logs-*' }],
  presets: [WINDOWS],
} as unknown as ConnectorManifest;
