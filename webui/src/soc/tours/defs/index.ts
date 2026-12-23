/**
 * The seven tour definitions, keyed by catalogue id (TOUR SPEC section 6). Written in part 2
 * against the integrated tree after the anchor audit (TOUR-D23), recorded in
 * `docs/research/2026-12-round21/TOUR/AS-BUILT.md`. A catalogue tour with no definition plans to
 * no steps and never starts.
 */
import type { TourId } from '../catalog';
import type { TourDef } from '../types';
import { CASE_MANAGER_TOUR } from './case-manager';
import { CHAT_TOUR } from './chat';
import { CONSOLE_TOUR } from './console';
import { HUNTS_TOUR } from './hunts';
import { LOGS_TOUR } from './logs';
import { RUNBOOKS_TOUR } from './runbooks';
import { SOURCES_TOUR } from './sources';

export const TOUR_DEFS: Partial<Record<TourId, TourDef>> = {
  console: CONSOLE_TOUR,
  'case-manager': CASE_MANAGER_TOUR,
  chat: CHAT_TOUR,
  logs: LOGS_TOUR,
  sources: SOURCES_TOUR,
  runbooks: RUNBOOKS_TOUR,
  hunts: HUNTS_TOUR,
};
