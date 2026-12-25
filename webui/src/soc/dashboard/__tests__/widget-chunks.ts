/**
 * I35 (Round 21): every widget body and the editable grid is its own lazy chunk
 * (`React.lazy` in `../registry.ts` and `../WidgetGrid.tsx`). A file whose cases draw a board
 * loads them once in a `beforeAll`, so a case's first render never waits on a cold chunk that
 * finishes loading after the case has ended, outside act.
 */
export async function loadWidgetChunks(): Promise<void> {
  await Promise.all([
    import('@/soc/dashboard/EditableGrid'),
    import('@/soc/dashboard/widgets/breakdown'),
    import('@/soc/dashboard/widgets/detection'),
    import('@/soc/dashboard/widgets/executive'),
    import('@/soc/dashboard/widgets/kpi'),
    import('@/soc/dashboard/widgets/lifecycle'),
    import('@/soc/dashboard/widgets/mitre'),
    import('@/soc/dashboard/widgets/mix'),
    import('@/soc/dashboard/widgets/risk'),
    import('@/soc/dashboard/widgets/shift'),
    import('@/soc/dashboard/widgets/strip'),
    import('@/soc/dashboard/widgets/tables'),
    import('@/soc/dashboard/widgets/trend'),
  ]);
}
