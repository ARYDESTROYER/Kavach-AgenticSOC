/**
 * The daily event review's grants as the server applies them (HUNT-D23). While role-based
 * access is off every signed-in account holds every grant, so the server also asks for a stored
 * role (`routes_hunts.py` `_floor`, `hunt_schedule.py` `MANAGE_FLOOR`, `RUN_FLOOR`,
 * `INVESTIGATE_FLOOR`) and answers `403 hunts_role_required` otherwise. The Console mirrors those
 * floors so it never offers an action the server refuses; with role-based access on, the grants
 * alone decide, and with sign-in off nothing is floored.
 */
import { useOptionalAuth, type AuthContextValue } from '@/soc/auth';
import { usePermission } from '@/soc/pages/PageAccess';

/** Change the schedule, turn it on or off, Mark benign, remove a suppression. */
export const MANAGE_FLOOR: readonly string[] = ['super_admin', 'soc_manager'];
/** Run now, grade, Promote. */
export const RUN_FLOOR: readonly string[] = [...MANAGE_FLOOR, 'analyst_tier2', 'analyst_tier1', 'responder'];
/** Investigate a lead. */
export const INVESTIGATE_FLOOR: readonly string[] = [...MANAGE_FLOOR, 'analyst_tier2'];

export interface HuntFloors {
  manage: boolean;
  run: boolean;
  investigate: boolean;
}

/** Which floors the signed-in role reaches (all true when no floor applies). */
export function huntFloors(auth: Pick<AuthContextValue, 'authEnabled' | 'rbacEnabled' | 'role'> | null): HuntFloors {
  if (!auth?.authEnabled || auth.rbacEnabled) return { manage: true, run: true, investigate: true };
  const role = String(auth.role ?? '');
  return { manage: MANAGE_FLOOR.includes(role), run: RUN_FLOOR.includes(role), investigate: INVESTIGATE_FLOOR.includes(role) };
}

export interface HuntGrants {
  /** `hunts:manage` and the manage floor. */
  manage: boolean;
  /** `hunts:run` and the run floor. */
  run: boolean;
  /** `hunts:run`, `cases:write`, `cases:reinvestigate` and the investigate floor. */
  investigate: boolean;
  /** `sources:read` (turning the review on and starting a run need it too). */
  readSources: boolean;
  /** The plain permission check, for grants the floors do not cover. */
  can: (resource: string, action: string) => boolean;
}

export function useHuntGrants(): HuntGrants {
  const can = usePermission();
  const floors = huntFloors(useOptionalAuth());
  return {
    manage: can('hunts', 'manage') && floors.manage,
    run: can('hunts', 'run') && floors.run,
    investigate: can('hunts', 'run') && can('cases', 'write') && can('cases', 'reinvestigate') && floors.investigate,
    readSources: can('sources', 'read'),
    can,
  };
}

/** Why Turn on is unavailable to a manager without `sources:read` (the enable route needs it). */
export const TURN_ON_NEEDS_SOURCES = 'Turning the review on also needs permission to read sources.';
