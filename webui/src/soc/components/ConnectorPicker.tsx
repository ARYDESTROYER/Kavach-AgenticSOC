/**
 * ConnectorPicker (Round 19 SRC, sources SPEC 5.4 step 1): "Choose a connector". A search box and the
 * connectors in groups (SIEM and log stores, EDR and XDR, Network transports, Message
 * queues, Object stores, Files), each card with its source mark, its full name (two lines
 * at most), how it ingests and one line of description. The cards are one tab stop (a
 * roving tab index): arrow keys, Home and End move between them, Enter chooses; ArrowDown in
 * Search moves to the first match and Enter there chooses it (SRC-X16). A connector this
 * backend saves but cannot read yet says so on its card (D37); the description is one line. Catalogue text is plain text.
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

/** Connectors this backend saves but does not read yet (D37: its reads are Elasticsearch only). */
const NOT_READ_YET = new Set(['opensearch', 'wazuh']);

/** The card's one line: the description's first sentence, cut at a word near 90 characters. */
export function oneLine(description: string | null | undefined, fallback: string): string {
  const text = String(description ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  const first = text.split(/(?<=[.!?])\s/)[0].replace(/\s*\([^)]*\)/g, '').replace(/[.!?]$/, '');
  if (first.length <= 90) return first;
  const cut = first.slice(0, 90);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 60)).replace(/[,;:]$/, '')}...`;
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
  const [active, setActive] = React.useState(0);
  const current = Math.min(active, Math.max(0, flat.length - 1));

  const focusAt = (index: number) => {
    const next = Math.max(0, Math.min(flat.length - 1, index));
    setActive(next);
    refs.current[next]?.focus();
  };

  let i = -1;
  return (
    <div className="space-y-5">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          className="pl-9"
          placeholder="Search connectors"
          aria-label="Search connectors"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && flat.length) {
              e.preventDefault();
              focusAt(0);
            } else if (e.key === 'Enter' && flat.length) {
              e.preventDefault();
              onSelect(flat[0]);
            }
          }}
        />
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
                      tabIndex={at === current ? 0 : -1}
                      onFocus={() => setActive(at)}
                      onClick={() => onSelect(c)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                          e.preventDefault();
                          focusAt(at + 1);
                        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                          e.preventDefault();
                          focusAt(at - 1);
                        } else if (e.key === 'Home') {
                          e.preventDefault();
                          focusAt(0);
                        } else if (e.key === 'End') {
                          e.preventDefault();
                          focusAt(flat.length - 1);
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
                      <span className="min-w-0 flex-1 space-y-0.5">
                        <span className="line-clamp-2 block text-sm font-semibold text-foreground">{c.display_name}</span>
                        <span className="block text-xs text-muted-foreground">{ingestWord(c)}</span>
                        <span className="block truncate text-xs text-muted-foreground">{oneLine(c.description, c.source_type)}</span>
                        {NOT_READ_YET.has(String(c.source_type)) ? (
                          <span className="block text-xs text-warning-text">Not read by this backend yet</span>
                        ) : null}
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
