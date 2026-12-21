/**
 * Round 19 SRC (sources SPEC 5.2, 5.6; SRC-C6, SRC-X8): a Demo source's Configuration as a
 * read-only summary of its record. The Demo push sources simulate senders whose vendor
 * connectors this backend may not register, so their settings are never drawn from a
 * connector form (never a pull connection form for a receiver). Values are plain text (#9).
 */
import type { SourceInstance } from '@/lib/types';
import { DemoNotice } from '@/soc/components/DemoNotice';

const ARRIVES: Record<string, string> = {
  pull: 'Pull (read from the store)',
  push_http: 'HTTP push (simulated)',
  push_syslog: 'Syslog listener (simulated)',
};

export function DemoSourceSummary({ source, typeLabel }: { source: SourceInstance; typeLabel: string }) {
  const record = source as SourceInstance & { protocol?: string; format?: string };
  const config = (source.config ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
  const rows: [string, string | null][] = [
    ['Name', source.display_name || source.id],
    ['Source ID', source.id],
    ['Connector', typeLabel],
    ['How events arrive', ARRIVES[String(source.ingest_mode)] ?? String(source.ingest_mode ?? '')],
    ['Protocol', text(record.protocol) ?? text(config.protocol)],
    ['Wire format', text(record.format) ?? text(config.format)],
    ['Index pattern', text(config.data_view_pattern)],
  ];
  return (
    <div className="space-y-4" data-testid="demo-source-summary">
      <DemoNotice>This source is managed for you. Its settings cannot be changed.</DemoNotice>
      <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-lg border border-border bg-card p-4 text-sm">
        {rows
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-words text-foreground">{value}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

export default DemoSourceSummary;
