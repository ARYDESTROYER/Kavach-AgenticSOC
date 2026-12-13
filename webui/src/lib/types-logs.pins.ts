/**
 * Compile-time pins of the Round 19 Logs explorer mirrors (`types-logs.ts`) to the
 * generated OpenAPI contract, in the pattern of `types-contract-pins.ts`. Type-only and
 * imported by nothing: it costs the bundle nothing, and `tsc --noEmit` fails here the
 * moment a backend model of the explorer gains, loses or renames a field or changes a
 * vocabulary while its mirror was not updated with it.
 */
import type { components, paths } from './api-types.gen';
import type {
  LogContextQuery,
  LogContextResult,
  LogExploreRequest,
  LogExploreResult,
  LogExploreSourceStatus,
  LogFieldCatalog,
  LogFieldStat,
  LogFieldsRequest,
  LogFieldsResult,
  LogHistogramBucket,
  LogHistogramRequest,
  LogHistogramResult,
  LogParseRequest,
  LogQueryConjunct,
  LogQueryIssue,
  LogQueryParse,
  LogQueryToken,
  LogTotal,
  LogValuesRequest,
  LogValuesResult,
  LogWindow,
} from './types-logs';

type S = components['schemas'];
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
type SameFields<M, K extends keyof S> = Equal<keyof M, keyof S[K]>;
type GetQuery<P extends keyof paths> = paths[P] extends { get: { parameters: { query?: infer Q } } }
  ? NonNullable<Q>
  : never;
type Field<K extends keyof S, F extends keyof S[K]> = NonNullable<S[K][F]>;

export type LogExplorerPins = [
  Expect<SameFields<LogQueryIssue, 'LogQueryIssue'>>,
  Expect<SameFields<LogQueryToken, 'LogQueryToken'>>,
  Expect<SameFields<LogQueryConjunct, 'LogQueryConjunct'>>,
  Expect<SameFields<LogQueryParse, 'LogQueryParse'>>,
  Expect<SameFields<LogTotal, 'LogTotal'>>,
  Expect<SameFields<LogWindow, 'LogWindow'>>,
  Expect<SameFields<LogExploreSourceStatus, 'LogExploreSourceStatus'>>,
  Expect<SameFields<LogParseRequest, 'LogParseRequest'>>,
  Expect<SameFields<LogExploreRequest, 'LogExploreRequest'>>,
  Expect<SameFields<LogHistogramRequest, 'LogHistogramRequest'>>,
  Expect<SameFields<LogFieldsRequest, 'LogFieldsRequest'>>,
  Expect<SameFields<LogValuesRequest, 'LogValuesRequest'>>,
  Expect<SameFields<LogExploreResult, 'LogExploreResult'>>,
  Expect<SameFields<LogHistogramBucket, 'LogHistogramBucket'>>,
  Expect<SameFields<LogHistogramResult, 'LogHistogramResult'>>,
  Expect<SameFields<LogFieldStat, 'LogFieldStat'>>,
  Expect<SameFields<LogFieldsResult, 'LogFieldsResult'>>,
  Expect<SameFields<LogValuesResult, 'LogValuesResult'>>,
  Expect<SameFields<LogFieldCatalog, 'LogFieldCatalog'>>,
  Expect<SameFields<LogContextResult, 'LogContextResult'>>,
  Expect<Equal<keyof LogContextQuery, keyof GetQuery<'/api/logs/explore/context'>>>,
  // Vocabularies.
  Expect<Equal<NonNullable<LogTotal['relation']>, Field<'LogTotal', 'relation'>>>,
  Expect<Equal<NonNullable<LogQueryIssue['severity']>, Field<'LogQueryIssue', 'severity'>>>,
  Expect<Equal<LogQueryToken['kind'], Field<'LogQueryToken', 'kind'>>>,
  Expect<Equal<NonNullable<LogExploreSourceStatus['error']>, Field<'LogExploreSourceStatus', 'error'>>>,
  Expect<Equal<NonNullable<LogExploreSourceStatus['mode']>, Field<'LogExploreSourceStatus', 'mode'>>>,
  Expect<Equal<NonNullable<LogExploreRequest['sort']>, Field<'LogExploreRequest', 'sort'>>>,
  Expect<Equal<NonNullable<LogHistogramRequest['split']>, Field<'LogHistogramRequest', 'split'>>>,
  Expect<Equal<NonNullable<LogFieldStat['basis']>, Field<'LogFieldStat', 'basis'>>>,
  Expect<Equal<NonNullable<LogValuesResult['basis']>, Field<'LogValuesResult', 'basis'>>>,
  Expect<Equal<NonNullable<LogContextResult['reason']>, Field<'LogContextResult', 'reason'>>>,
  Expect<Equal<NonNullable<LogContextResult['same']>, Field<'LogContextResult', 'same'>>>,
];
