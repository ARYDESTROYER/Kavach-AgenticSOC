/**
 * Round 19 (EVT): each source's connector type and display name, for its `SourceMark` and
 * its name in the event tables and the source strip (a case's events carry only the source
 * id). One read of `GET /api/sources` per page load, shared by every table; an unknown or
 * failed read draws the generic mark and the id. Lazy only.
 */
import * as React from 'react';

import { api } from '@/lib/api';

interface SourceInfo {
  types: Record<string, string>;
  names: Record<string, string>;
}

const EMPTY: SourceInfo = { types: {}, names: {} };

let cache: Promise<SourceInfo> | null = null;
let resolved: SourceInfo | null = null;

function load(): Promise<SourceInfo> {
  if (!cache) {
    let pending: Promise<{ sources?: Array<{ id?: unknown; source_type?: unknown; display_name?: unknown }> }>;
    try {
      pending = api.listSources();
    } catch {
      return Promise.resolve(EMPTY);
    }
    cache = Promise.resolve(pending)
      .then((res) => {
        const out: SourceInfo = { types: {}, names: {} };
        for (const source of res?.sources ?? []) {
          if (!source || typeof source.id !== 'string') continue;
          out.types[source.id] = String(source.source_type ?? '');
          if (typeof source.display_name === 'string' && source.display_name.trim()) {
            out.names[source.id] = source.display_name;
          }
        }
        resolved = out;
        return out;
      })
      .catch(() => {
        cache = null;
        return EMPTY;
      });
  }
  return cache;
}

/** Forget the cached read (tests). */
export function resetSourceTypes(): void {
  cache = null;
  resolved = null;
}

function useSourceInfo(): SourceInfo {
  const [info, setInfo] = React.useState<SourceInfo>(() => resolved ?? EMPTY);
  React.useEffect(() => {
    if (resolved) return undefined;
    let live = true;
    void load().then((next) => {
      // An empty answer (no sources, a failed read) changes nothing on screen.
      if (live && Object.keys(next.types).length) setInfo(next);
    });
    return () => {
      live = false;
    };
  }, []);
  return info;
}

/** `{source_id: source_type}`, empty until the read lands. */
export function useSourceTypes(): Record<string, string> {
  return useSourceInfo().types;
}

/** `{source_id: display name}`, empty until the read lands (a row without a name shows its id). */
export function useSourceNames(): Record<string, string> {
  return useSourceInfo().names;
}
