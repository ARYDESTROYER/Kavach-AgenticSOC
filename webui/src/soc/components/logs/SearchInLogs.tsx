/**
 * Round 19 (EVT SPEC 5.12): "Search in Logs" for a case's entity. It opens Logs on the last
 * 7 days with the entity's keyword condition (`@ip:"10.0.0.5"`), so every event that holds
 * the value in any role is found. The value becomes query text ONLY through the one
 * serialiser (`@/lib/query-text`, #9); a value it refuses, or an entity kind Logs has no
 * keyword for, draws nothing. Reading Logs needs `sources:read`; without it nothing shows.
 *
 * It sits in the case's entity row beside Copy and Ask AI, so it takes their labelled chip
 * shape (Round 19 INT): one row of three alike actions, not two chips and a text link.
 */
import { Search } from 'lucide-react';

import { conditionText } from '@/lib/query-text';
import { cn } from '@/lib/cn';
import { focusRing } from '@/lib/ui-recipes';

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
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 text-2xs font-medium leading-normal text-primary transition-colors hover:border-primary/40 hover:bg-primary/10 print:hidden [&_svg]:size-3',
        focusRing,
      )}
      data-testid="search-in-logs"
    >
      <Search aria-hidden />
      Search in Logs
    </a>
  );
}

export default SearchInLogs;
