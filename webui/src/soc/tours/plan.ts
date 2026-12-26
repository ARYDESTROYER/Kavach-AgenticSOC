/**
 * The tour planner (Round 21 TOUR SPEC 5.5), pure: a definition and one viewer's context
 * give the steps that viewer sees, each with its anchor and its copy.
 *
 * - A step whose `when` fails is dropped (a grant the viewer lacks; Demo on or off).
 * - On phones (`ctx.phone`, `MOBILE_QUERY`, never the sheet query) a step with `phone: null`
 *   is dropped and a step with a `phone` anchor uses it.
 * - The copy is picked by precedence demo, noGrant, grant, phone, default; the first that
 *   applies wins and the plan records which one it was. At resolution the host uses the
 *   step's `fallback` copy when the step resolved through a fallback anchor and the planned
 *   copy came from grant, phone or default ({@link copyFor}); a demo or noGrant copy is kept.
 * - An unavailable tour (its page not offered, or its grant not held) plans to no steps.
 */
import { tourAvailable, type TourCatalogEntry } from './catalog';
import type { AnchorId, Grant, Side, StepCopy, TourDef, TourStepDef } from './types';

export { tourAvailable } from './catalog';

export interface PlanContext {
  has(resource: string, action: string): boolean;
  /** Demo mode is on. */
  demo: boolean;
  /** The phone layout (`MOBILE_QUERY`). */
  phone: boolean;
}

export type CopySource = 'demo' | 'noGrant' | 'grant' | 'phone' | 'default';

export interface PlannedStep {
  id: string;
  anchor: AnchorId | null;
  fallbacks: readonly AnchorId[];
  side: Side;
  optional: boolean;
  opensCase: boolean;
  needsCase: boolean;
  /** Dropped when the step with this id resolves through a fallback; null when none. */
  needsAnchorOf: string | null;
  copy: StepCopy;
  copyFrom: CopySource;
  /** The step's fallback copy, when it has one. */
  fallbackCopy: StepCopy | null;
}

const holdsAny = (grants: readonly Grant[], has: PlanContext['has']) =>
  grants.some(([resource, action]) => has(resource, action));

function pickCopy(step: TourStepDef, ctx: PlanContext): { copy: StepCopy; from: CopySource } {
  const v = step.variants;
  if (v?.demo && ctx.demo) return { copy: v.demo, from: 'demo' };
  if (v?.noGrant && !holdsAny(v.noGrant.anyOf, ctx.has)) return { copy: v.noGrant.copy, from: 'noGrant' };
  if (v?.grant && holdsAny(v.grant.anyOf, ctx.has)) return { copy: v.grant.copy, from: 'grant' };
  if (v?.phone && ctx.phone) return { copy: v.phone, from: 'phone' };
  return { copy: step.copy, from: 'default' };
}

/** The steps one viewer sees, in order; `[]` for a tour they cannot take. */
export function planTour(def: TourDef | undefined, entry: TourCatalogEntry, ctx: PlanContext): PlannedStep[] {
  if (!def || !tourAvailable(entry, ctx.has)) return [];
  const out: PlannedStep[] = [];
  for (const step of def.steps) {
    const when = step.when;
    if (when?.grant && !ctx.has(when.grant[0], when.grant[1])) continue;
    if (when && typeof when.demo === 'boolean' && when.demo !== ctx.demo) continue;
    if (ctx.phone && step.phone === null) continue;
    const anchor = ctx.phone && step.phone !== undefined ? step.phone : step.anchor;
    const { copy, from } = pickCopy(step, ctx);
    out.push({
      id: step.id,
      anchor,
      fallbacks: step.fallbacks ?? [],
      side: step.side ?? 'bottom',
      optional: Boolean(step.optional),
      opensCase: Boolean(step.opensCase),
      needsCase: Boolean(step.needsCase),
      needsAnchorOf: step.needsAnchorOf ?? null,
      copy,
      copyFrom: from,
      fallbackCopy: step.variants?.fallback ?? null,
    });
  }
  return out;
}

/** The copy a step shows once it resolved (`via` the anchor, a fallback, or nothing). */
export function copyFor(step: PlannedStep, via: 'anchor' | 'fallback' | 'none'): StepCopy {
  if (via === 'fallback' && step.fallbackCopy && (step.copyFrom === 'grant' || step.copyFrom === 'phone' || step.copyFrom === 'default')) {
    return step.fallbackCopy;
  }
  return step.copy;
}

/**
 * The plan for a tour that opens a case when it starts with a case already open (TOUR-D8):
 * when none of the steps before the first `needsCase` step can be on screen (`laidOut` says no
 * element for any of their anchors or fallbacks has a box, as when the case replaces the queue
 * below the side-by-side width or the queue is folded), those steps are dropped and the tour
 * starts at the case. Otherwise, or for a tour without an `opensCase` step, the plan is kept.
 */
export function planFromOpenCase(plan: readonly PlannedStep[], laidOut: (id: AnchorId) => boolean): PlannedStep[] {
  const first = plan.findIndex((step) => step.needsCase);
  if (first <= 0 || !plan.slice(0, first).some((step) => step.opensCase)) return [...plan];
  const before = plan.slice(0, first);
  const shown = before.some((step) => [step.anchor, ...step.fallbacks].some((id) => typeof id === 'string' && laidOut(id)));
  return shown ? [...plan] : plan.slice(first);
}
