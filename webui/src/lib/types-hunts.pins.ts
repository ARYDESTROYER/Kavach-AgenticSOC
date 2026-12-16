/**
 * Compile-time pins of the Round 20 hunting mirrors (`types-hunts.ts`) to the generated
 * OpenAPI contract, in the pattern of `types-contract-pins.ts`. Type-only and imported by
 * nothing: it costs the bundle nothing, and `tsc --noEmit` fails here the moment a model in
 * `backend/app/models_hunts.py` gains, loses or renames a field or changes a vocabulary
 * while its mirror was not updated with it.
 */
import type { components } from './api-types.gen';
import type { ChatResponse } from './types';
import type { HuntCodeOutcome, HuntDataGap, HuntHypothesis, HuntOutcome, HuntState } from './types-hunts';

type S = components['schemas'];
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
type SameFields<M, K extends keyof S> = Equal<keyof M, keyof S[K]>;

export type HuntPins = [
  Expect<SameFields<HuntHypothesis, 'HuntHypothesis'>>,
  Expect<SameFields<HuntDataGap, 'HuntDataGap'>>,
  Expect<SameFields<HuntCodeOutcome, 'HuntCodeOutcome'>>,
  Expect<SameFields<HuntOutcome, 'HuntOutcome'>>,
  Expect<Equal<HuntState, S['HuntOutcome']['state']>>,
  Expect<Equal<HuntState, S['HuntCodeOutcome']['state']>>,
  Expect<Equal<NonNullable<ChatResponse['hunt']>, HuntOutcome>>,
  Expect<Equal<'hunt' extends keyof S['ChatResponse'] ? true : false, true>>,
];
