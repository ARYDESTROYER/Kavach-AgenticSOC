import { act } from '@testing-library/react';

/**
 * I35 (Round 21): every widget body and the editable grid is its own lazy chunk
 * (`React.lazy` in `../registry.ts` and `../WidgetGrid.tsx`). A file whose cases draw a board
 * loads them once in a `beforeAll`, so a case's first render never waits on a cold chunk that
 * finishes loading after the case has ended, outside act.
 */
export async function loadWidgetChunks(): Promise<void> {
  await Promise.all([import('@/soc/dashboard/EditableGrid'), loadWidgetBodies()]);
}

/**
 * The widget bodies only, for a file that checks the editable grid (and the drag library under
 * it) is loaded only when a board is edited.
 */
export async function loadWidgetBodies(): Promise<void> {
  await Promise.all([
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

/**
 * I43: for a file that checks the editable grid loads only when a board is edited. Call it right
 * after an edit mode render, which starts loading the grid's chunk: it waits inside act for that
 * same load, so the case's one second wait for the grid never covers the chunk's first, cold load.
 */
export async function editableGridLoaded(): Promise<void> {
  await act(async () => {
    await import('@/soc/dashboard/EditableGrid');
  });
}
