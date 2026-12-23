/**
 * The seven tour definitions, keyed by catalogue id (TOUR SPEC section 6). Empty in part 1:
 * the tours are written in part 2, against the integrated tree, after the anchor audit
 * (TOUR-D23). A catalogue tour with no definition plans to no steps and never starts.
 */
import type { TourId } from '../catalog';
import type { TourDef } from '../types';

export const TOUR_DEFS: Partial<Record<TourId, TourDef>> = {};
