/**
 * InspectorHost: the Workspace's ONE step inspector (Round 20 CHATUI D14, SPEC 5.7).
 *
 * Inspect on any step of any answer opens one SideSheet inspector at the `record` width
 * (560px) holding one record; Inspect on another step, in the same answer or another one,
 * swaps the record in place and never opens a second sheet. The host decides the sheet's
 * modality from the conversation's own geometry (`inspectorBeside`): non-modal (no scrim,
 * the transcript, its Inspect buttons and the composer stay usable) only when the part of
 * the conversation zone it leaves uncovered is at least 640px, else modal. Over an open
 * report split it lies on top and leaves the report open. It closes when the conversation
 * changes (New chat, another thread) and survives re-renders of the same one. Focus goes
 * back to the Inspect button that opened it, or the last one used while it was open.
 *
 * `Message` reads {@link InspectorContext}: with a host it calls `open`; without one (the
 * Case Manager embed) it keeps its own per-turn modal sheet. The content and copy are
 * `StepInspector`'s, unchanged.
 */
import * as React from 'react';

import type { StepInspectorProps } from '../message/StepInspector';
import type { RunLogStep } from '../message/RunLog';
import { C_MIN, RAIL_TOTAL, STRIP_TOTAL, type RailMode } from './useChatGeometry';

/**
 * The inspector's own chunk: it loads on the first Inspect, never with the page (the
 * route stays inside its size budget, SPEC 9.4 M9). `Message`'s per-turn sheet uses it too.
 */
export const LazyStepInspector = React.lazy(() => import('../message/StepInspector').then((m) => ({ default: m.StepInspector })));

/** The inspector's `record` width (35rem). */
export const INSPECTOR_WIDTH_PX = 560;

/** One record: the step, the answer it belongs to and how to ask about it. */
export interface InspectorRecord {
  step: RunLogStep;
  /** The saved answer (Workspace); `null` = nothing stored to read. */
  conversationId: string | null;
  messageId: string | null;
  /** Ask in a new turn (`retry_step` or `follow_up`). */
  onAsk: StepInspectorProps['onAsk'];
  /** The analyst's question the answer replied to, and its recency (`answerRecencies`). */
  question: string | null;
  questionRecency: number;
}

export interface InspectorContextValue {
  /** Show `record`, opened from `opener` (the Inspect button that focus returns to). */
  open: (record: InspectorRecord, opener: HTMLElement | null) => void;
}

/** Null outside a host: `Message` then keeps its own per-turn sheet (the embed). */
export const InspectorContext = React.createContext<InspectorContextValue | null>(null);

export function useInspectorHost(): InspectorContextValue | null {
  return React.useContext(InspectorContext);
}

/** The conversation zone the rail mode takes (with its hairline). */
export function railZonePx(rail: RailMode | null): number {
  if (rail === 'docked') return RAIL_TOTAL;
  if (rail === 'strip') return STRIP_TOTAL;
  return 0;
}

/**
 * Non-modal when the conversation keeps at least 640px uncovered beside the sheet
 * (frame − 560 − the rail zone ≥ 640, SPEC 5.7); modal otherwise.
 */
export function inspectorBeside(frameWidth: number, rail: RailMode | null): boolean {
  if (!(frameWidth > 0)) return false;
  return frameWidth - INSPECTOR_WIDTH_PX - railZonePx(rail) >= C_MIN;
}

/**
 * How far the conversation gives way at its end edge while a non-modal inspector is shown
 * (Round 20 CHATUI review X1): the sheet lies over the frame's last 560px, so without this
 * the centred column ran under it (the bubble, the prose and Send cut off). The section
 * takes an end margin of the part of the sheet that overlaps it, so the lane and the column
 * centre in the uncovered zone (at least 640px, `inspectorBeside`). An open report split
 * already holds `splitPx` of that overlap; a modal sheet covers the page and moves nothing.
 */
export function inspectorInsetPx(shown: boolean, beside: boolean, splitPx: number): number {
  if (!shown || !beside) return 0;
  return Math.max(0, INSPECTOR_WIDTH_PX - Math.max(0, splitPx));
}

export interface InspectorHostProps {
  /** The sheet sits beside the conversation (non-modal) or over it (modal). */
  beside: boolean;
  /** An answer is being written (the footer's actions wait). */
  busy: boolean;
  /** Changes with every New chat and thread switch: the sheet closes. */
  conversationKey: string | number;
  /** Told whether a record is shown, before paint, so the conversation can give way (X1). */
  onShownChange?: (shown: boolean) => void;
  children: React.ReactNode;
}

export function InspectorHost({ beside, busy, conversationKey, onShownChange, children }: InspectorHostProps) {
  const [record, setRecord] = React.useState<InspectorRecord | null>(null);
  const [open, setOpen] = React.useState(false);
  const shown = open && record !== null;
  // A layout effect: the conversation's end margin lands in the frame the sheet opens in.
  React.useLayoutEffect(() => {
    onShownChange?.(shown);
  }, [shown, onShownChange]);
  /** The Inspect button used last: focus goes back to it on close. */
  const openerRef = React.useRef<HTMLElement | null>(null);

  const value = React.useMemo<InspectorContextValue>(
    () => ({
      open: (next, opener) => {
        openerRef.current = opener;
        setRecord(next);
        setOpen(true);
      },
    }),
    [],
  );

  // Another conversation: the record belongs to the one that is gone.
  const keyRef = React.useRef(conversationKey);
  React.useEffect(() => {
    if (keyRef.current === conversationKey) return;
    keyRef.current = conversationKey;
    setOpen(false);
    setRecord(null);
  }, [conversationKey]);

  const returnFocus = React.useCallback(() => openerRef.current, []);

  return (
    <InspectorContext.Provider value={value}>
      {children}
      {record ? (
        <React.Suspense fallback={null}>
          <LazyStepInspector
            host={{ beside }}
            step={record.step}
            open={open}
            conversationId={record.conversationId}
            messageId={record.messageId}
            onOpenChange={setOpen}
            returnFocus={returnFocus}
            onAsk={record.onAsk}
            busy={busy}
            question={record.question}
            questionRecency={record.questionRecency}
          />
        </React.Suspense>
      ) : null}
    </InspectorContext.Provider>
  );
}
