/**
 * ConnectorPicker (Round 19 SRC, sources SPEC 5.4 step 1): "Choose a connector". A search box and the
 * connectors in groups (SIEM and log stores, EDR and XDR, Network transports, Message
 * queues, Object stores, Files), each card with its source mark, its full name (two lines
 * at most), how it ingests and one line of description. Arrow keys move between cards and
 * Enter chooses. Catalogue text is plain text.
 */
import * as React from 'react';
import { Search } from 'lucide-react';

import type { ConnectorManifest } from '@/lib/types';
import { cn } from '@/lib/cn';
import { SourceMark } from '@/design-system/source-mark';
import { Input } from '@/ui/input';

const GROUPS: { id: string; label: string }[] = [
  { id: 'siem', label: 'SIEM and log stores' },
  { id: 'edr_xdr', label: 'EDR and XDR' },
  { id: 'transport', label: 'Network transports' },
  { id: 'queue', label: 'Message queues' },
  { id: 'object_store', label: 'Object stores' },
  { id: 'file', label: 'Files' },
];

const INGEST_WORD: Record<string, string> = {
  pull: 'Pull',
  push_http: 'HTTP push',
  push_syslog: 'Syslog listener',
  push_socket: 'Socket listener',
  queue: 'Queue consumer',
  object_store: 'Object store',
  stream: 'Stream',
};

export function ingestWord(manifest: ConnectorManifest): string {
  const first = (manifest.ingest_modes ?? [])[0];
  return INGEST_WORD[String(first)] ?? 'Receiver';
}

export interface ConnectorPickerProps {
  connectors: ConnectorManifest[];
  onSelect: (manifest: ConnectorManifest) => void;
}

export function ConnectorPicker({ connectors, onSelect }: ConnectorPickerProps) {
  const [query, setQuery] = React.useState('');
  const refs = React.useRef<HTMLButtonElement[]>([]);
  const q = query.trim().toLowerCase();
  const filtered = connectors.filter((c) => !q || `${c.display_name} ${c.source_type} ${c.description ?? ''}`.toLowerCase().includes(q));
  const grouped = GROUPS.map((g) => ({
    ...g,
    items: filtered.filter((c) => String(c.category) === g.id).sort((a, b) => a.display_name.localeCompare(b.display_name)),
  }));
  const other = filtered.filter((c) => !GROUPS.some((g) => g.id === String(c.category)));
  if (other.length) grouped.push({ id: 'other', label: 'Other', items: other });
  const flat = grouped.flatMap((g) => g.items);
  refs.current = [];

  const move = (from: number, delta: number) => {
    const next = Math.max(0, Math.min(flat.length - 1, from + delta));
    refs.current[next]?.focus();
  };

  let i = -1;
  return (
    <div className="space-y-5">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input className="pl-9" placeholder="Search connectors" aria-label="Search connectors" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {flat.length === 0 ? <p className="text-sm text-muted-foreground">No connector matches. Try another word.</p> : null}
      {grouped
        .filter((g) => g.items.length)
        .map((g) => (
          <section key={g.id} aria-labelledby={`chooser-${g.id}`} className="space-y-2">
            <h3 id={`chooser-${g.id}`} className="text-sm font-medium text-muted-foreground">
              {g.label}
            </h3>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {g.items.map((c) => {
                i += 1;
                const at = i;
                return (
                  <li key={c.source_type}>
                    <button
                      type="button"
                      ref={(el) => {
                        if (el) refs.current[at] = el;
                      }}
                      onClick={() => onSelect(c)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                          e.preventDefault();
                          move(at, 1);
                        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                          e.preventDefault();
                          move(at, -1);
                        }
                      }}
                      className={cn(
                        'flex h-full w-full items-start gap-3 rounded-lg border border-border bg-card p-3 text-left transition-colors',
                        'hover:border-primary/60 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      )}
                    >
                      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-primary">
                        <SourceMark sourceType={c.source_type} decorative className="size-5" />
                      </span>
                      <span className="min-w-0 space-y-0.5">
                        <span className="line-clamp-2 block text-sm font-semibold text-foreground">{c.display_name}</span>
                        <span className="block text-xs text-muted-foreground">{ingestWord(c)}</span>
                        <span className="line-clamp-1 block text-xs text-muted-foreground">{c.description || c.source_type}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
    </div>
  );
}

export default ConnectorPicker;
