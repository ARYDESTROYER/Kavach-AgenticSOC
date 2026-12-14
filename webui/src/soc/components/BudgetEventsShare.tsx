/**
 * The events share on the Budget card (Round 19 EVR, SPEC 5.5): the field that sets it and
 * the sentence under the gauge that says where it stands.
 *
 * Investigations of event clusters stop once the AI spend (chat excluded, alert spend
 * included) reaches `budget.events_share` of a ceiling, so alerts keep the rest. The
 * Budget card loads this module lazily (its own chunk), so the Models page's preload list
 * in the entry chunk stays as it was (D36). Amounts appear only when the server sent them
 * (a viewer with `cost:view`); nothing here decides anything (#3).
 */
import { ExplainTrigger } from '@/design-system/explain';
import { eventsShareSentence } from '@/lib/events-share';
import { explainEventsShare } from '@/lib/explain/events';
import { useViewerZone } from '@/soc/appearance';
import { useNavigateOptional } from '@/soc/router';
import { NumPref } from '@/soc/pages/settings/primitives';
import type { BudgetStatus } from '@/soc/pages/Models.api';

/** The events share field's help (SPEC 5.5, C9). */
export const EVENTS_SHARE_HELP =
  "Investigations of event clusters stop once the day's AI spend, chat excluded, reaches this share of the daily budget, so alerts keep the rest. Alert spend counts toward it. It applies when the budget only warns, too. 100% turns it off.";

/** The share as the field's whole percentage (0 to 100). */
export function sharePct(share: number | undefined): number {
  const value = typeof share === 'number' && Number.isFinite(share) ? share : 0.6;
  return Math.round(Math.max(0, Math.min(1, value)) * 100);
}

/** "Stop event investigations at": the share as a whole percentage of the budget. */
export function EventsShareField({
  share,
  disabled,
  onChange,
}: {
  share: number | undefined;
  disabled?: boolean;
  /** The new share as a fraction (0 to 1). */
  onChange: (share: number) => void;
}) {
  return (
    <NumPref
      label="Stop event investigations at"
      unit="% of the budget"
      min={0}
      max={100}
      step={5}
      value={sharePct(share)}
      disabled={disabled}
      help={EVENTS_SHARE_HELP}
      onChange={(pct) => onChange(Math.max(0, Math.min(100, pct)) / 100)}
      className="sm:col-span-2"
    />
  );
}

/** Under the gauge: where the events share stands, one sentence with an Explain. */
export function EventsShareLine({ status }: { status: BudgetStatus }) {
  const zone = useViewerZone();
  const navigate = useNavigateOptional();
  const share = status.events_share;
  if (!share) return null;
  const sentence = eventsShareSentence({
    share,
    dailyCap: status.daily?.cap ?? null,
    monthlyCap: status.monthly?.cap ?? null,
    zone,
  });
  return (
    <p className="text-sm text-muted-foreground" data-testid="budget-events-share" data-share-reached={share.reached ? '' : undefined}>
      <ExplainTrigger explanation={explainEventsShare({ share: share.share, sentence })}>
        <span>{sentence}</span>
      </ExplainTrigger>
      {share.reached ? (
        <>
          {' '}
          <button
            type="button"
            className="rounded-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => navigate('metrics', { tab: 'operational' })}
          >
            See event routing
          </button>
        </>
      ) : null}
    </p>
  );
}
