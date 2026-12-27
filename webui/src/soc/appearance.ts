/**
 * The Appearance preferences a page reads (Round 19 UIF, D24): table density and the
 * viewer's time zone. Both live per user in `UserPrefs.misc` (absent means the default) and
 * are set under Settings, Account, Appearance (`CustomizationSection`).
 *
 * Read them through the hooks here, never from `prefs.misc` directly, so a stored value the
 * Console does not know reads as the default and a change applies everywhere at once (the
 * prefs context re-renders every reader). Lazy only: no entry-path module imports this file.
 */
import * as React from 'react';

import {
  DEFAULT_VIEWER_ZONE,
  formatClock,
  formatDay,
  formatDayTime,
  formatEventTime,
  formatRange,
  formatRelative,
  formatStamp,
  otherZoneText,
  stampIsClock,
  timeHeader,
  zoneLabel,
  zoneName,
  type TimeInput,
  type ViewerZone,
} from '@/lib/time';
import { useOptionalPrefs } from '@/soc/prefs';

/** `UserPrefs.misc` key: the table density (`default` or `compact`). */
export const TABLE_DENSITY_PREF_KEY = 'table_density';
/** `UserPrefs.misc` key: the viewer's time zone (`local` or `utc`). */
export const TIME_ZONE_PREF_KEY = 'time_zone';

/** How tight every record table sits. `default` is the Round 14 operational rhythm. */
export type TableDensity = 'default' | 'compact';

/** The stored density, or `default` for anything else (an absent or unknown value). */
export function readTableDensity(misc: Record<string, unknown> | null | undefined): TableDensity {
  return misc?.[TABLE_DENSITY_PREF_KEY] === 'compact' ? 'compact' : 'default';
}

/** The stored zone, or the default (`local`) for anything else. */
export function readViewerZone(misc: Record<string, unknown> | null | undefined): ViewerZone {
  return misc?.[TIME_ZONE_PREF_KEY] === 'utc' ? 'utc' : DEFAULT_VIEWER_ZONE;
}

/** The viewer's table density (the default outside a prefs provider). */
export function useTableDensity(): TableDensity {
  return readTableDensity(useOptionalPrefs()?.prefs.misc);
}

/** The viewer's time zone (the default outside a prefs provider). */
export function useViewerZone(): ViewerZone {
  return readViewerZone(useOptionalPrefs()?.prefs.misc);
}

/** The time formatters bound to the viewer's zone (stable while the zone does not change). */
export interface BoundTimeFormat {
  zone: ViewerZone;
  eventTime: (value: TimeInput, opts?: { ms?: boolean }) => string;
  clock: (value: TimeInput, opts?: { seconds?: boolean }) => string;
  day: (value: TimeInput, opts?: { year?: 'always' | 'auto' }) => string;
  dayTime: (value: TimeInput) => string;
  range: (from: TimeInput, to: TimeInput, opts?: { compact?: boolean }) => string;
  relative: (value: TimeInput) => string;
  /** When a reading was taken: "18:50:13 UTC" today, else "21 Dec 2026, 18:50 UTC" (UIG2-D3). */
  stamp: (value: TimeInput, opts?: { seconds?: boolean }) => string;
  /** Whether `stamp` prints the time-of-day form for this instant. */
  stampIsClock: (value: TimeInput) => boolean;
  other: (value: TimeInput) => string;
  header: (label: string) => string;
  label: (at?: TimeInput) => string;
  name: () => string;
}

/** Bind every formatter to a zone (pure; `useTimeFormat` memoises it per zone). */
export function bindTimeFormat(zone: ViewerZone): BoundTimeFormat {
  return {
    zone,
    eventTime: (value, opts) => formatEventTime(value, { zone, ...opts }),
    clock: (value, opts) => formatClock(value, { zone, ...opts }),
    day: (value, opts) => formatDay(value, { zone, ...opts }),
    dayTime: (value) => formatDayTime(value, { zone }),
    range: (from, to, opts) => formatRange(from, to, { zone, ...opts }),
    relative: (value) => formatRelative(value),
    stamp: (value, opts) => formatStamp(value, { zone, ...opts }),
    stampIsClock: (value) => stampIsClock(value, { zone }),
    other: (value) => otherZoneText(value, zone),
    header: (label) => timeHeader(label, zone),
    label: (at) => zoneLabel(zone, at ?? Date.now()),
    name: () => zoneName(zone),
  };
}

/** The time formatters in the viewer's zone. */
export function useTimeFormat(): BoundTimeFormat {
  const zone = useViewerZone();
  return React.useMemo(() => bindTimeFormat(zone), [zone]);
}
