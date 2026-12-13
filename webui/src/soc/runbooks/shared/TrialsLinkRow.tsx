/**
 * The Agent effectiveness link to runbook trials (Round 19 TRIAL, SPEC §5.8, D7): one line and
 * one link, no figure (the trials' figures live on the Runbooks library's Trials panel and each
 * runbook's Trial view). The link's href is the library (a new tab opens its top); a plain click
 * asks the library to scroll to the Trials panel and focus its heading. `runbooks:read` only.
 */
import { Panel } from '@/design-system';
import { useOptionalAuth } from '@/soc/auth';
import { useRouteLinkClick } from '@/soc/route-link';
import { pageHash, useNavigateOptional } from '@/soc/router';

export function TrialsLinkRow() {
  // Optional: the page also renders where no sign-in context exists (it then shows nothing).
  const canRead = useOptionalAuth()?.hasPermission('runbooks', 'read') ?? false;
  const navigate = useNavigateOptional();
  const href = pageHash('runbooks');
  const fallback = useRouteLinkClick(href);
  if (!canRead) return null;
  return (
    <Panel as="section" title="Runbook trials" data-trials-link-row="">
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-foreground">
        <span>Runbook trials compare a version&apos;s guidance with the normal investigation on the same cases.</span>
        <a
          href={href}
          onClick={(event) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            if (!navigate) {
              fallback(event);
              return;
            }
            event.preventDefault();
            navigate('runbooks', { runbookPanel: 'trials' });
          }}
          className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Open runbook trials
        </a>
      </p>
    </Panel>
  );
}

export default TrialsLinkRow;
