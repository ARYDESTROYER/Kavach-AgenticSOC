/**
 * The guided tour definitions (Round 21 TOUR SPEC 5.5). A tour is data: an ordered list of
 * steps, each pointing at one anchor, with its copy and the variants a viewer's grants,
 * Demo mode or a phone pick. The planner (`plan.ts`) turns a definition into the steps one
 * viewer sees; the runner (`runner.ts`) walks them.
 */
import type { TourId } from './catalog';

/** A `resource:action` grant, as a pair. */
export type Grant = readonly [resource: string, action: string];

export interface StepCopy {
  title: string;
  body: string;
}

/** `<area>.<name>` (TOUR-D24): an alias of the shell, or a `data-tour` attribute. */
export type AnchorId = string;

/** The grammar every anchor id follows (TOUR-D24). */
export const ANCHOR_ID_PATTERN = /^[a-z]+\.[a-z-]+$/;

export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface TourStepDef {
  /** `<tour>.<name>`, unique across all tours, the dismissed-intro grammar. */
  id: string;
  /** null: a centred step with no ring. */
  anchor: AnchorId | null;
  /** Tried in order, each from 300 ms into the wait. */
  fallbacks?: readonly AnchorId[];
  /** The anchor on phones (MOBILE_QUERY); omitted means `anchor`; null drops the step on phones. */
  phone?: AnchorId | null;
  /** Card side on desktop; default 'bottom'. */
  side?: Side;
  /** Drop the step unless the viewer holds `grant`, or unless Demo is (not) active. */
  when?: { grant?: Grant; demo?: boolean };
  /** No anchor or fallback found within the wait: skip the step (else show it centred). */
  optional?: boolean;
  /** Triage tour: Next opens the first queue row's case when none is open; a case opening advances. */
  opensCase?: boolean;
  /** Triage tour: dropped when no case is open after the `opensCase` step. */
  needsCase?: boolean;
  /**
   * The id of an earlier step of the same tour. When that step resolves through one of its
   * fallbacks (what it points at is not on the page, such as the Sources list before any
   * source exists), this step is dropped, so the tour never waits for an anchor that cannot
   * appear.
   */
  needsAnchorOf?: string;
  copy: StepCopy;
  variants?: {
    /** Shown when a fallback anchor was used (beats grant, phone and default). */
    fallback?: StepCopy;
    demo?: StepCopy;
    phone?: StepCopy;
    /** Viewer holds at least one of `anyOf`. */
    grant?: { anyOf: readonly Grant[]; copy: StepCopy };
    /** Viewer holds none of `anyOf`. */
    noGrant?: { anyOf: readonly Grant[]; copy: StepCopy };
  };
}

export interface TourDef {
  id: TourId;
  steps: readonly TourStepDef[];
}
