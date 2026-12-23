/**
 * CategoryMark (Round 21, SRC 7.4): the category drawing of a vendor preset, by the same
 * drawing rules as `SourceMark` (24 by 24, stroke 1.65, `currentColor`). Imported as
 * `@/design-system/category-mark`, from lazy chunks only: the design-system barrel never
 * re-exports it or its catalogue, so neither reaches the entry chunk (SRC-D24).
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import { CATEGORY_MARK_BY_KEY, type PresetMarkKey } from './assets/category-marks';
import { MarkGeometry } from './mark-geometry';

export interface CategoryMarkProps extends Omit<React.SVGAttributes<SVGSVGElement>, 'children'> {
  /** The preset category to draw. An unknown key draws nothing. */
  category: PresetMarkKey;
  /** Hide the mark from assistive technology when adjacent text already names it. */
  decorative?: boolean;
  /** Optional accessible override. */
  label?: string;
}

/**
 * Whether this Console draws a mark for a preset category. A newer server may send a category
 * this version does not know; its callers then draw the connector's own mark instead.
 */
export function hasCategoryMark(category: string | null | undefined): boolean {
  return typeof category === 'string' && CATEGORY_MARK_BY_KEY.has(category as PresetMarkKey);
}

export const CategoryMark = React.forwardRef<SVGSVGElement, CategoryMarkProps>(
  ({ category, decorative = false, label, className, ...props }, ref) => {
    const definition = CATEGORY_MARK_BY_KEY.get(category);
    if (!definition) return null;
    return (
      <svg
        ref={ref}
        viewBox="0 0 24 24"
        className={cn('size-5 shrink-0', className)}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
        role={decorative ? undefined : 'img'}
        aria-hidden={decorative ? true : undefined}
        aria-label={decorative ? undefined : label || definition.label}
        data-category-mark={definition.id}
        data-category={category}
        {...props}
      >
        <MarkGeometry definition={definition} />
      </svg>
    );
  },
);
CategoryMark.displayName = 'CategoryMark';
