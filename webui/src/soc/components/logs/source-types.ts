/**
 * Round 19 (EVT): each source's connector type, for its `SourceMark` in the event tables
 * and the source strip. One read of `GET /api/sources` per page load, shared by every
 * table; an unknown or failed read draws the generic mark. Lazy only.
 */
import * as React from 'react';

import { api } from '@/lib/api';

let cache: Promise<Record<string, string>> | null = null;
let resolved: Record<string, string> | null = null;

function load(): Promise<Record<string, string>> {
  if (!cache) {
    let pending: Promise<{ sources?: Array<{ id?: unknown; source_type?: unknown }> }>;
    try {
      pending = api.listSources();
    } catch {
      return Promise.resolve({});
    }
    cache = Promise.resolve(pending)
      .then((res) => {
        const out: Record<string, string> = {};
        for (const source of res?.sources ?? []) {
          if (source && typeof source.id === 'string') out[source.id] = String(source.source_type ?? '');
        }
        resolved = out;
        return out;
      })
      .catch(() => {
        cache = null;
        return {};
      });
  }
  return cache;
}

/** Forget the cached read (tests). */
export function resetSourceTypes(): void {
  cache = null;
  resolved = null;
}

/** `{source_id: source_type}`, empty until the read lands. */
export function useSourceTypes(): Record<string, string> {
  const [types, setTypes] = React.useState<Record<string, string>>(() => resolved ?? {});
  React.useEffect(() => {
    if (resolved) return undefined;
    let live = true;
    void load().then((next) => {
      // An empty answer (no sources, a failed read) changes nothing on screen.
      if (live && Object.keys(next).length) setTypes(next);
    });
    return () => {
      live = false;
    };
  }, []);
  return types;
}
