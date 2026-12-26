/**
 * LoadingNumeral: a KPI tile's numeral on a first load (Round 19 UIX SPEC 5.0, the
 * Runbooks shape promoted). The tile keeps its geometry while the data is on its way, so
 * nothing moves when the number lands. Round 21 (UIL L2, UIL-D9): a static frame drawn by
 * `KpiTile loading`, never a pulse, with no caption under it; the strip says "Loading
 * figures" once. A tile whose figure is being replaced keeps KpiTile `pending` instead.
 * Decorative (`aria-hidden`).
 */
export function LoadingNumeral() {
  return (
    <span
      data-loading-numeral=""
      className="inline-block h-[0.9em] w-12 rounded bg-muted align-middle"
      aria-hidden
    />
  );
}

export default LoadingNumeral;
