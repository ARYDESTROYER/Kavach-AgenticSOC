/**
 * LoadingNumeral: a KPI tile's numeral on a first load (Round 19 UIX SPEC 5.0, the
 * Runbooks shape promoted). The tile keeps its geometry while the data is on its way, so
 * nothing moves when the number lands: pass it as the tile's `value` with `sub="Loading"`.
 * A tile whose figure is being replaced keeps KpiTile `pending` instead. Decorative
 * (`aria-hidden`): the "Loading" line under it is the words; under reduced motion it does
 * not pulse.
 */
export function LoadingNumeral() {
  return (
    <span
      data-loading-numeral=""
      className="inline-block h-[0.9em] w-12 animate-pulse rounded bg-muted align-middle motion-reduce:animate-none"
      aria-hidden
    />
  );
}

export default LoadingNumeral;
