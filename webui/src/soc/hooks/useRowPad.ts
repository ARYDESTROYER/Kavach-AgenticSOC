/**
 * `useRowPad()`: the body-cell padding of a raw table for the viewer's table density
 * (Round 19 UIX SPEC 5.0, D24): `'py-1'` when Settings, Account, Appearance asks for a
 * compact table (the `DataTable` compact rhythm), else `''`. Append it last to each body
 * cell's `className` so `cn` (tailwind-merge) resolves it over the default padding.
 */
import { useTableDensity } from '@/soc/appearance';

export function useRowPad(): '' | 'py-1' {
  return useTableDensity() === 'compact' ? 'py-1' : '';
}
