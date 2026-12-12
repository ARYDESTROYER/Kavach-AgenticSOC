/**
 * TimeText: one instant on screen (Round 19 UIF, `@/lib/time`).
 *
 * A `<time>` element in the viewer's zone (Settings, Account, Appearance), with the zone
 * printed in the text and the same instant in the other zone as its title. `kind` picks the
 * shape:
 *
 *   event     "2026-12-12 21:26:31 UTC"  an event or audit instant
 *   dayTime   "12 Dec 2026, 21:26 UTC"   a record's time to the minute
 *   day       "12 Dec 2026"              a day (no zone: a day has none to print)
 *   clock     "21:26:31"                 under a column header that names the zone
 *   relative  "5m ago"                   the absolute instant is the title
 *
 * Unparseable input renders the shared dash, with no `dateTime`.
 */

import { cn } from '@/lib/cn';
import { toMs, type TimeInput } from '@/lib/time';
import { useTimeFormat } from '@/soc/appearance';

export type TimeTextKind = 'event' | 'dayTime' | 'day' | 'clock' | 'relative';

export interface TimeTextProps {
  value: TimeInput;
  kind?: TimeTextKind;
  className?: string;
}

export function TimeText({ value, kind = 'dayTime', className }: TimeTextProps) {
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
            : t.dayTime(at);
  if (at === null) return <span className={className}>{text}</span>;
  // A relative or clock reading names its full instant in the viewer's zone first.
  const title = kind === 'relative' || kind === 'clock' ? `${t.eventTime(at)}\n${t.other(at)}` : t.other(at);
  return (
    <time dateTime={new Date(at).toISOString()} title={title} className={cn('tabular-nums', className)}>
      {text}
    </time>
  );
}
TimeText.displayName = 'TimeText';

export default TimeText;
