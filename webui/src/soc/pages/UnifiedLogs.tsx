/**
 * Logs: the `logs` route (Triage). Round 19 (EVT SPEC 5): the route renders the Logs
 * explorer (`components/logs/explorer/LogsExplorer.tsx`): one query language over every
 * source that can be browsed, a volume chart, the field sidebar, the one event table and
 * the one event sheet, paging to 2,000 rows, URL state and Live.
 *
 * The Round 14 and Round 18 links still open: their keys (`logQuery`, `sourceId`, `rule`,
 * `severity`, `severity_gte` and the entity filter) are validated again and rewritten once
 * into the explorer's query (`explorer/legacy-link.ts`); `parseLogsDeepLink` and the
 * 90-day bound are re-exported here for the callers that check a link the way Logs reads
 * it (the rule sheet). Reading events needs `sources:read`; without it a typed or shared
 * link shows the page's title and one refusal and sends nothing.
 */
import type { NavOpts } from '@/lib/types';
import { LogsExplorer } from '@/soc/components/logs/explorer/LogsExplorer';
import { useRoute } from '@/soc/router';

import { PageAccess } from './PageAccess';

export {
  MAX_WINDOW_DAYS,
  boundMs,
  legacyQuery,
  logsLinkOpts,
  parseLogsDeepLink,
  type LogEntityFilter,
  type LogsDeepLink,
} from '@/soc/components/logs/explorer/legacy-link';

export interface UnifiedLogsPageProps {
  /**
   * NavOpts to read instead of the router's (an embed or a test). The route itself passes
   * nothing: the page reads the router, so the registry carries no render thunk.
   */
  opts?: NavOpts;
}

export default function UnifiedLogsPage(props: UnifiedLogsPageProps = {}) {
  return (
    <PageAccess resource="sources" action="read" title="Logs" message="You do not have access to log sources.">
      <UnifiedLogsView {...props} />
    </PageAccess>
  );
}

function UnifiedLogsView({ opts: explicit }: UnifiedLogsPageProps) {
  const route = useOptionalRoute();
  const opts = explicit ?? (route?.page === 'logs' ? route.opts : undefined);
  return <LogsExplorer opts={opts} />;
}

/** The route, or null outside a router (an embed). */
function useOptionalRoute(): ReturnType<typeof useRoute> | null {
  try {
    return useRoute();
  } catch {
    return null;
  }
}
