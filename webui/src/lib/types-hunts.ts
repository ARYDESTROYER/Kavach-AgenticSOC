/**
 * Round 20 hunting contract (HUNT SPEC 4.4). Type-only: zero runtime bytes.
 *
 * Mirrors `backend/app/models_hunts.py`. Part 1 holds the hunt outcome of a chat answer
 * (`ChatResponse.hunt`, HUNT-07); the daily event review's models join in part 2. The
 * state is the assistant's reading of its hunt, never a verdict by code: show it marked as
 * the assistant's. Every string is model-written or log-derived: render it as plain text (#9).
 */

/** The four outcomes of a hunt. */
export type HuntState = 'validated' | 'invalidated' | 'inconclusive' | 'failed_no_data';

/** ABLE: actor, behaviour, location, evidence (each at most 300 characters). */
export interface HuntHypothesis {
  actor?: string;
  /** The wire key; shown as "Behaviour". */
  behavior?: string;
  location?: string;
  evidence?: string;
}

/** A source the hunt could not read for lack of data, with the fields it lacks. */
export interface HuntDataGap {
  /** At most 120 characters; "all sources" when no source holds the record kind. */
  source: string;
  /** At most 8 field names; empty when the source holds none of the records at all. */
  fields?: string[];
}

/** The outcome code computed for one `run_hunt` call of the turn. */
export interface HuntCodeOutcome {
  hunt_id: string;
  state: HuntState;
}

/** A hypothesis hunt's outcome as the answer states it (HUNT-07). */
export interface HuntOutcome {
  state: HuntState;
  hypothesis?: HuntHypothesis;
  /** At most 8 ATT&CK ids from the bundled corpus. */
  mitre?: string[];
  /** At most 12 refs to this answer's artifacts (`tN.aK` or `tN.aK#rowM`). */
  findings?: string[];
  /** At most 8. */
  data_gaps?: HuntDataGap[];
  /** At most 6: the outcomes code computed for the turn's `run_hunt` calls. */
  code_outcomes?: HuntCodeOutcome[];
  /** True when the stated state equals every code outcome, false when it differs, null without `run_hunt`. */
  matches_code?: boolean | null;
}
