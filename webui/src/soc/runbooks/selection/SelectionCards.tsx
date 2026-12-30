/**
 * Settings, Integrations, Runbooks, Runbooks on cases, "How a runbook is chosen" (Round 21,
 * R21-RBS SPEC 8.1 and 9.1): four method cards in one radio group.
 *
 * * One Radix radio group, one tab stop, the arrows move; each card's description and chips
 *   reach a screen reader through `aria-describedby`; the chosen card has a 2px edge and the
 *   radio dot, never colour alone; every card is at least 44px tall.
 * * A method this release holds back (it missed its quality gate, SIGNOFF S5; since I104 that
 *   is Similar description alone) says why, in its own words, and cannot be chosen. The server
 *   names the methods a person may choose (`available_methods`); when it cannot be asked, the
 *   release's own list applies.
 * * Choosing a different method than the one saved asks first when running runbook trials
 *   would end (SPEC 8.2): the confirm lists them, and is shown too when they cannot be read.
 *   Confirm changes the page's unsaved settings; the page's Save writes them, and the server
 *   ends the trials after it, audited first (#2).
 * * Demo Mode (SIGNOFF W2): the cards stay live. A method chosen in the Demo is held in the
 *   Demo session and changes nothing stored; the Demo notice says so, and no trial ends.
 * * The trial-ending sentence and the Demo notice show only while a method other than the
 *   current one can be chosen (SIGNOFF I4). Beside a server that offers Rules alone one line
 *   says so instead, and the radio group's description reads that line.
 *
 * Nothing here decides a case (#3): a runbook never closes or escalates one.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import { getRunbookSelectionTrialsAffected } from '@/lib/api-runbooks';
import type { RunbookSelectionMethod, RunbookSelectionTrialsAffected } from '@/lib/types-runbooks';
import { useOptionalAuth } from '@/soc/auth';
import { DemoNotice } from '@/soc/components/DemoNotice';
import { useDemo } from '@/soc/demo';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';

import { SELECTION_METHODS_AVAILABLE_FALLBACK } from './config';
import { ConfirmMethodChange, confirmNeeded } from './ConfirmMethodChange';
import {
  CARD_CHIPS,
  CONFIRM_CHECKING,
  CONTROL_HELP,
  CONTROL_HELP_TRIALS,
  CONTROL_LABEL,
  DEFAULT_BADGE,
  DEMO_NOTICE,
  GUIDANCE_SENTENCE,
  METHOD_LABEL,
  ONLY_METHOD_LINE,
  SELECTION_METHODS,
  SHARED_LINE,
  UNAVAILABLE_LABEL,
  cardDescription,
  unavailableReason,
} from './method-words';

/** The methods a person may choose in this release, as the server names them (null: unknown). */
export function useSelectionAvailability(): {
  available: readonly RunbookSelectionMethod[];
  affected: RunbookSelectionTrialsAffected | null;
} {
  const auth = useOptionalAuth();
  const canRead = auth ? auth.hasPermission('settings', 'read') : true;
  const [affected, setAffected] = React.useState<RunbookSelectionTrialsAffected | null>(null);
  React.useEffect(() => {
    if (!canRead) return undefined;
    const controller = new AbortController();
    getRunbookSelectionTrialsAffected(controller.signal)
      .then((value) => setAffected(value))
      .catch(() => {
        /* The release's own list applies; the confirm reads again when a card is chosen. */
      });
    return () => controller.abort();
  }, [canRead]);
  const listed = affected?.available_methods;
  const available = listed && listed.length ? (listed as RunbookSelectionMethod[]) : SELECTION_METHODS_AVAILABLE_FALLBACK;
  return { available, affected };
}

export interface SelectionCardsProps {
  /** The method in the page's unsaved settings. */
  value: RunbookSelectionMethod;
  /** The method saved now (a change from it may end trials). */
  saved: RunbookSelectionMethod;
  /** AI picks' shortlist size, named in its card. */
  shortlistSize: number;
  available: readonly RunbookSelectionMethod[];
  /** Runbooks are off: the cards are disabled with the section. */
  disabled?: boolean;
  /** A refused save naming the method (the server's words). */
  error?: string | null;
  onChange: (method: RunbookSelectionMethod) => void;
  /**
   * Read the trials a change to `to` would end (defaults to the API; a test passes its own).
   * A trial recorded under `to` keeps running, so it is not listed (review RBS-A7).
   */
  readAffected?: (to: RunbookSelectionMethod) => Promise<RunbookSelectionTrialsAffected>;
}

/** How long a pending read waits before the cards say they are checking (the L rules' 200 ms). */
export const CHECKING_DELAY_MS = 200;

const readAffectedFor = (to: RunbookSelectionMethod) => getRunbookSelectionTrialsAffected(undefined, to);

interface Pending {
  to: RunbookSelectionMethod;
  affected: RunbookSelectionTrialsAffected | null;
}

export function SelectionCards({
  value,
  saved,
  shortlistSize,
  available,
  disabled = false,
  error = null,
  onChange,
  readAffected = readAffectedFor,
}: SelectionCardsProps) {
  const { active: demo } = useDemo();
  const baseId = React.useId();
  const labelId = `${baseId}-label`;
  const helpId = `${baseId}-help`;
  const demoId = `${baseId}-demo`;
  const onlyId = `${baseId}-only`;
  const errorId = `${baseId}-error`;
  const groupRef = React.useRef<HTMLDivElement | null>(null);
  // Focus returns to the chosen card's radio (the group itself takes no focus).
  const returnRef = React.useMemo<React.RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        const group = groupRef.current;
        return group?.querySelector<HTMLElement>('[role="radio"][data-state="checked"]') ?? group;
      },
    }),
    [],
  );
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [checking, setChecking] = React.useState(false);
  // A read that is still pending after 200 ms says so under the cards (review RBS-X11).
  const [checkingShown, setCheckingShown] = React.useState(false);
  React.useEffect(() => {
    if (!checking) {
      setCheckingShown(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setCheckingShown(true), CHECKING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [checking]);
  const asked = React.useRef(0);

  const choose = (next: string) => {
    const method = next as RunbookSelectionMethod;
    if (method === value || !available.includes(method)) return;
    // Back to the method saved now, or a choice the Demo holds (it ends no trial, SIGNOFF W2):
    // nothing ends, so nothing is asked (review RBS-X12).
    if (method === saved || demo) {
      onChange(method);
      return;
    }
    const ticket = ++asked.current;
    setChecking(true);
    readAffected(method)
      .then((affected) => {
        if (ticket !== asked.current) return;
        if (confirmNeeded(affected)) setPending({ to: method, affected });
        else onChange(method);
      })
      .catch(() => {
        // Unreadable: say trials, if there are any, end.
        if (ticket === asked.current) setPending({ to: method, affected: null });
      })
      .finally(() => {
        if (ticket === asked.current) setChecking(false);
      });
  };

  // A save can end trials, and the Demo can hold a choice, only while another method can be
  // chosen (SIGNOFF I4); with Rules alone the one line says so.
  const choosable = available.some((method) => method !== value);
  const describedBy = [helpId, choosable ? (demo ? demoId : null) : onlyId, error ? errorId : null].filter(Boolean).join(' ');

  return (
    <div className="space-y-3" data-selection-cards="">
      <div>
        <p id={labelId} className="text-base font-medium leading-5 text-foreground">
          {CONTROL_LABEL}
        </p>
        <p id={helpId} className="mt-0.5 max-w-[42rem] text-sm text-muted-foreground">
          {choosable ? `${CONTROL_HELP} ${CONTROL_HELP_TRIALS}` : CONTROL_HELP}
        </p>
        {choosable ? null : (
          <p id={onlyId} className="mt-0.5 max-w-[42rem] text-sm text-muted-foreground" data-selection-only-method="">
            {ONLY_METHOD_LINE}
          </p>
        )}
      </div>
      {choosable && demo ? (
        <DemoNotice data-testid="selection-demo-notice">
          <span id={demoId}>{DEMO_NOTICE}</span>
        </DemoNotice>
      ) : null}
      <RadioGroup
        ref={groupRef}
        value={value}
        onValueChange={choose}
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        aria-busy={checking || undefined}
        disabled={disabled}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        data-selection-group=""
      >
        {SELECTION_METHODS.map((method) => {
          const id = `${baseId}-${method}`;
          const nameId = `${id}-name`;
          const badgeId = `${id}-badge`;
          const descId = `${id}-desc`;
          const chipsId = `${id}-chips`;
          const reasonId = `${id}-reason`;
          const usable = available.includes(method);
          const chosen = value === method;
          return (
            <label
              key={method}
              htmlFor={id}
              data-method-card={method}
              data-chosen={chosen ? 'true' : undefined}
              data-unavailable={usable ? undefined : 'true'}
              className={cn(
                'flex min-h-11 items-start gap-3 rounded-lg border bg-card p-3 transition-colors',
                // Forced colours drop the ring (a box shadow) and paint every edge one colour, so
                // there the chosen card's edge is 2px and Highlight, the system's selected colour (X8).
                chosen
                  ? 'border-primary ring-1 ring-inset ring-primary forced-colors:border-2 forced-colors:border-[Highlight]'
                  : 'border-border',
                usable && !disabled ? 'cursor-pointer' : 'cursor-not-allowed bg-muted/40',
                usable && !disabled && !chosen && 'hover:border-border-strong',
              )}
            >
              <RadioGroupItem
                id={id}
                value={method}
                disabled={!usable || disabled}
                // The card's label wraps the description too; the name alone names the radio,
                // and the description, chips and reason describe it once (review RBS-X2).
                aria-labelledby={method === 'rules' ? `${nameId} ${badgeId}` : nameId}
                aria-describedby={[descId, chipsId, usable ? null : reasonId].filter(Boolean).join(' ')}
                className="mt-0.5"
              />
              <span className="min-w-0 flex-1 space-y-1.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span id={nameId} className="text-sm font-semibold text-foreground">
                    {METHOD_LABEL[method]}
                  </span>
                  {method === 'rules' ? (
                    <span
                      id={badgeId}
                      className="rounded-sm border border-border bg-muted px-1.5 py-0.5 text-xs font-medium leading-none text-muted-foreground"
                    >
                      {DEFAULT_BADGE}
                    </span>
                  ) : null}
                </span>
                <span id={descId} className="block text-sm text-muted-foreground">
                  {cardDescription(method, shortlistSize)}
                </span>
                <span id={chipsId} className="flex flex-wrap gap-1.5">
                  {CARD_CHIPS[method].map((chip, i) => (
                    // The card shows hover with its edge, so the chips keep their outline (review RBS-X10).
                    <span key={chip} className="rounded-sm border border-border px-1.5 py-0.5 text-xs leading-none text-foreground">
                      {chip}
                      {i < CARD_CHIPS[method].length - 1 ? <span className="sr-only">,</span> : null}
                    </span>
                  ))}
                </span>
                {usable ? null : (
                  <span id={reasonId} className="block text-sm text-foreground" data-unavailable-reason="">
                    <span className="font-medium">{UNAVAILABLE_LABEL}.</span> {unavailableReason(method)}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </RadioGroup>
      <p className="min-h-5 text-sm text-muted-foreground" aria-live="polite" data-selection-checking="">
        {checkingShown ? CONFIRM_CHECKING : ''}
      </p>
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-critical-text" data-selection-error="">
          {error}
        </p>
      ) : null}
      <div className="max-w-[42rem] space-y-1 text-sm text-muted-foreground">
        <p>{SHARED_LINE}</p>
        <p>{GUIDANCE_SENTENCE}</p>
      </div>
      <ConfirmMethodChange
        open={pending !== null}
        from={value}
        to={pending?.to ?? value}
        affected={pending?.affected ?? null}
        returnFocusRef={returnRef}
        onConfirm={() => {
          if (pending) onChange(pending.to);
        }}
        onClose={() => setPending(null)}
      />
    </div>
  );
}

export default SelectionCards;
