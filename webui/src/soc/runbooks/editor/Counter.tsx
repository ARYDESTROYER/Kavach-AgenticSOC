/**
 * The character counter beside a runbook field's label ("120 of 2,800"), shared by the
 * runbook details and the step form (Round 17).
 *
 * Round 17 made the fields ten times longer, so the counter also speaks to a screen reader
 * user, without chatter:
 *  - a visually hidden "Up to 2,800 characters." hint, which the field's control names in
 *    its `aria-describedby` (`counterHintId(controlId)`), so the limit is read with the
 *    field;
 *  - a polite live announcement of the count, made only once the text reaches nine tenths
 *    of the limit, and only after typing stops ({@link COUNTER_ANNOUNCE_DELAY_MS}): "2,560
 *    of 2,800 characters.", or "Over the limit: 2,900 of 2,800 characters." Below nine
 *    tenths, and when a field first shows, nothing is announced. The editor reuses one step
 *    form for every step, so a counter whose control changes (another step was selected)
 *    takes the new text as that field's opening value, not as typing, and drops the last
 *    field's words.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';

/** How long typing must pause before the count is announced. */
export const COUNTER_ANNOUNCE_DELAY_MS = 1_000;
/** The share of the limit from which the count is announced. */
export const COUNTER_ANNOUNCE_RATIO = 0.9;

/** The id of a field's limit hint, from the id of its control. */
export function counterHintId(controlId: string): string {
  return `${controlId}-limit`;
}

/** The hint the control is described by: "Up to 2,800 characters." */
export function counterHintText(max: number): string {
  return `Up to ${max.toLocaleString()} characters.`;
}

/** What the live region says for `length` of `max`, or nothing below nine tenths. */
export function counterAnnouncement(length: number, max: number): string {
  if (length > max) return `Over the limit: ${length.toLocaleString()} of ${max.toLocaleString()} characters.`;
  if (length >= Math.ceil(max * COUNTER_ANNOUNCE_RATIO)) {
    return `${length.toLocaleString()} of ${max.toLocaleString()} characters.`;
  }
  return '';
}

export function Counter({
  value,
  max,
  controlId,
}: {
  value: string | null | undefined;
  max: number;
  /** The id of the field's control; the hint takes `counterHintId(controlId)`. */
  controlId: string;
}) {
  const length = (value ?? '').length;
  const [spoken, setSpoken] = React.useState('');
  // The control the last length belongs to: a new one (the first render, or the editor
  // switched to another step that reuses this counter) shows its opening value.
  const counted = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (counted.current !== controlId) {
      // A field newly shown is not typing: nothing to announce, and the last field's
      // words go.
      counted.current = controlId;
      setSpoken('');
      return undefined;
    }
    const text = counterAnnouncement(length, max);
    if (!text) {
      setSpoken('');
      return undefined;
    }
    const timer = window.setTimeout(() => setSpoken(text), COUNTER_ANNOUNCE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [length, max, controlId]);
  return (
    <span className="inline-flex items-center" data-field-counter="">
      <span className={cn('text-xs tabular-nums', length > max ? 'text-critical-text' : 'text-muted-foreground')}>
        {length.toLocaleString()} of {max.toLocaleString()}
      </span>
      <span id={counterHintId(controlId)} className="sr-only">
        {counterHintText(max)}
      </span>
      <span className="sr-only" aria-live="polite" data-counter-announcement="">
        {spoken}
      </span>
    </span>
  );
}
