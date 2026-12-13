/**
 * Round 19 (EVT SPEC 5.12): "Search in Logs" for a case's entity. It opens Logs on the last
 * 7 days with the entity's keyword condition (`@ip:"10.0.0.5"`), so every event that holds
 * the value in any role is found. The value becomes query text ONLY through the one
 * serialiser (`@/lib/query-text`, #9); a value it refuses, or an entity kind Logs has no
 * keyword for, draws nothing. Reading Logs needs `sources:read`; without it nothing shows.
 */
import { Search } from 'lucide-react';

import { conditionText } from '@/lib/query-text';

import { useAuth } from '@/soc/auth';
import { pageHash } from '@/soc/router';

/** The Logs keyword of each case entity type. */
const KEYWORD: Readonly<Record<string, string>> = {
  ip: '@ip',
  user: '@user',
  host: '@host',
  domain: '@domain',
  file_hash: '@hash',
  hash: '@hash',
  url: '@url',
};

/** The Logs link for an entity, or null when it cannot be written as a query. */
export function searchInLogsHref(type: string | null | undefined, value: string | null | undefined): string | null {
  const keyword = type ? KEYWORD[type.toLowerCase()] : undefined;
  if (!keyword || !value) return null;
  const q = conditionText(keyword, value, 'for');
  return q ? pageHash('logs', { q, from: 'now-7d', to: 'now' }) : null;
}

/** The sign-in context, or null outside it (a host rendered on its own). */
function useAuthOrNull(): ReturnType<typeof useAuth> | null {
  try {
    return useAuth();
  } catch {
    return null;
  }
}

export function SearchInLogs({ type, value }: { type: string | null | undefined; value: string | null | undefined }) {
  const auth = useAuthOrNull();
  const href = searchInLogsHref(type, value);
  if (!href || !auth?.hasPermission('sources', 'read')) return null;
  return (
    <a
      href={href}
      className="inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="search-in-logs"
    >
      <Search className="size-3.5" aria-hidden />
      Search in Logs
    </a>
  );
}

export default SearchInLogs;
