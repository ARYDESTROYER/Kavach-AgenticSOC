/**
 * TimeText: one instant on screen (Round 19 UIF, `@/lib/time`).
 *
 * A `<time>` element in the viewer's zone (Settings, Account, Appearance), with the zone
 * printed in the text. `kind` picks the shape:
 *
 *   event     "2026-12-12 21:26:31 UTC"  an event or audit instant
 *   dayTime   "12 Dec 2026, 21:26 UTC"   a record's time to the minute
 *   day       "12 Dec 2026"              a day (no zone: a day has none to print)
 *   clock     "21:26:31"                 under a column header that names the zone
 *   relative  "5m ago"                   a relative reading of the instant
 *   stamp     "18:50:13 UTC"             when a reading was taken: the time of day today,
 *                                        else "21 Dec 2026, 18:50 UTC" (Round 21 UIG2-D3)
 *
 * The full instant behind a short reading (`relative`, `clock`, a `stamp` of today) is never
 * a mouse-only affordance (ui-standard, Accessibility):
 *
 *   - a screen reader always hears it: it follows the visible words as visually hidden text
 *     ("5m ago, 2026-12-12 21:26:31 UTC");
 *   - `detail` (opt-in) makes the element a tab stop with the shared tooltip, on hover and
 *     keyboard focus, carrying the full instant and the same instant in the other zone. Off
 *     by default: a table of a hundred rows must not become a hundred tab stops, so a table
 *     names the zone in its header and leaves the detail to the row's own record view.
 *
 * Without `detail` there is no native `title` either. Unparseable input renders the shared
 * dash, with no `dateTime`.
 */

import { cn } from '@/lib/cn';
import { toMs, type TimeInput } from '@/lib/time';
import { useTimeFormat } from '@/soc/appearance';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/ui/tooltip';

export type TimeTextKind = 'event' | 'dayTime' | 'day' | 'clock' | 'relative' | 'stamp';

export interface TimeTextProps {
  value: TimeInput;
  kind?: TimeTextKind;
  /**
   * Show the full instant and the other zone in the shared tooltip on hover and keyboard
   * focus (the element becomes a tab stop). Default off.
   */
  detail?: boolean;
  className?: string;
}

export function TimeText({ value, kind = 'dayTime', detail = false, className }: TimeTextProps) {
  const t = useTimeFormat();
  const at = toMs(value);
  const text =
    kind === 'event'
      ? t.eventTime(at)
      : kind === 'day'
        ? t.day(at)
        : kind === 'clock'
          ? t.clock(at)
          : kind === 'relative'
            ? t.relative(at)
            : kind === 'stamp'
              ? t.stamp(at)
              : t.dayTime(at);
  if (at === null) return <span className={className}>{text}</span>;
  // A relative or clock reading, and a stamp that shows only the time of day, names its full
  // instant in the viewer's zone, for everyone.
  const full =
    kind === 'relative' || kind === 'clock' || (kind === 'stamp' && t.stampIsClock(at)) ? t.eventTime(at) : null;
  const element = (
    <time
      dateTime={new Date(at).toISOString()}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- with `detail` the time is a tooltip trigger: its hover content must be reachable by keyboard too (WCAG 1.4.13, ui-standard: the shared tooltip shows on hover and keyboard focus)
      tabIndex={detail ? 0 : undefined}
      data-time-kind={kind}
      className={cn(
        'tabular-nums',
        detail && 'rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      {text}
      {full ? <span className="sr-only">, {full}</span> : null}
    </time>
  );
  if (!detail) return element;
  // Its own provider (like HelpTip), so it works outside a page-level one.
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>{element}</TooltipTrigger>
        <TooltipContent>
          {full ? <span className="block tabular-nums">{full}</span> : null}
          <span className="block tabular-nums text-muted-foreground">{t.other(at)}</span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
TimeText.displayName = 'TimeText';

export default TimeText;
