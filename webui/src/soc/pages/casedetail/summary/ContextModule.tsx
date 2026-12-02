/**
 * The Summary's "Context" module (Round 17): the case's MITRE ATT&CK techniques and how
 * many cases correlation linked to it, each linking to its section on Evidence.
 *
 * Its two parts have different authors, so the module carries no tag of its own; each part
 * carries an icon tag: the AI mapped the techniques, the code (correlation) linked the
 * cases. The techniques are the threat context's list (the triage read's `mitre`, from the
 * bundled corpus): up to four, the id with the corpus's name and tactics in the corpus's own
 * words (in two columns across a wide pane), and "+N more" for the rest, which Threat
 * context lists.
 *
 * SECURITY (#9): technique names and tactics are the curated corpus's (trusted) and still
 * render as text nodes; ids are checked against the technique id grammar. Read only (#3).
 */
import { ProvenanceTag } from '@/soc/components/ProvenanceTag';

import type { TriageMitre } from '../triageReads';
import { QUIET_LINK, SummaryLink, SummaryModule } from './SummaryModule';

/** At most this many techniques show on the Summary. */
export const CONTEXT_TECHNIQUES = 4;

/** Whether the Context module has something to show. */
export function hasContext(mitre: TriageMitre | null | undefined, relatedCount: number): boolean {
  return Boolean((mitre && mitre.total > 0) || relatedCount > 0);
}

const PART_LABEL = 'mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground';

export interface ContextModuleProps {
  mitre: TriageMitre | null;
  relatedCount: number;
  onOpenThreatContext?: () => void;
  onOpenRelated?: () => void;
  className?: string;
}

export function ContextModule({ mitre, relatedCount, onOpenThreatContext, onOpenRelated, className }: ContextModuleProps) {
  const shown = mitre ? mitre.techniques.slice(0, CONTEXT_TECHNIQUES) : [];
  const more = mitre ? Math.max(0, mitre.total - shown.length) : 0;
  const moreText = shown.length ? `+${more.toLocaleString()} more` : more.toLocaleString();
  return (
    <SummaryModule
      id="context"
      title="Context"
      link={
        <SummaryLink onClick={onOpenThreatContext} testId="summary-link-threat">
          Threat context
        </SummaryLink>
      }
      className={className}
    >
      <div className="@container/context">
        {mitre && mitre.total > 0 ? (
          <div data-testid="summary-mitre">
            <p className={PART_LABEL}>
              MITRE ATT&amp;CK
              <ProvenanceTag kind="ai" variant="icon" />
            </p>
            {/* Across a wide pane the techniques sit in two columns. */}
            <ul className="grid gap-2 @[34rem]/context:grid-cols-2 @[34rem]/context:gap-x-6">
              {shown.map((t) => (
                <li key={t.id} className="min-w-0" data-technique={t.id}>
                  <p className="flex min-w-0 items-baseline gap-2 text-sm text-foreground">
                    <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground" data-summary-value="id">
                      {t.id}
                    </span>
                    {t.name ? <span className="min-w-0 truncate" title={t.name}>{t.name}</span> : null}
                  </p>
                  {t.tactics.length ? (
                    <p className="truncate text-xs text-muted-foreground" title={t.tactics.join(', ')}>
                      {t.tactics.join(', ')}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            {more > 0 && onOpenThreatContext ? (
              <button
                type="button"
                onClick={onOpenThreatContext}
                className={`${QUIET_LINK} mt-1.5`}
                data-testid="summary-mitre-more"
                // The visible words begin the name (WCAG 2.5.3), then the noun and where it goes.
                aria-label={`${moreText} technique${more === 1 ? '' : 's'} in Threat context`}
              >
                <span data-summary-value="count">{shown.length ? moreText : `${moreText} technique${more === 1 ? '' : 's'}`}</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {relatedCount > 0 ? (
          <div
            className={mitre && mitre.total > 0 ? 'mt-4 border-t border-border/60 pt-3' : undefined}
            data-testid="summary-related"
          >
            <p className={PART_LABEL}>
              Related cases
              <ProvenanceTag kind="code" variant="icon" />
            </p>
            {onOpenRelated ? (
              <button type="button" onClick={onOpenRelated} className={QUIET_LINK}>
                <span data-summary-value="count">
                  {relatedCount.toLocaleString()} related case{relatedCount === 1 ? '' : 's'}
                </span>
              </button>
            ) : (
              <p className="text-sm text-foreground" data-summary-value="count">
                {relatedCount.toLocaleString()} related case{relatedCount === 1 ? '' : 's'}
              </p>
            )}
          </div>
        ) : null}
      </div>
    </SummaryModule>
  );
}

export default ContextModule;
