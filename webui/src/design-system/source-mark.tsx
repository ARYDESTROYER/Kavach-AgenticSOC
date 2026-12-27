import * as React from 'react';

import { cn } from '@/lib/cn';
import { FALLBACK_SOURCE_MARK, SOURCE_MARK_BY_TYPE } from './assets/source-marks';
import { MarkGeometry } from './mark-geometry';

export interface SourceMarkProps extends Omit<React.SVGAttributes<SVGSVGElement>, 'children'> {
  /** Wire-compatible connector/source type. Unknown values use the generic mark. */
  sourceType: string;
  /** Hide the mark from assistive technology when adjacent text already names it. */
  decorative?: boolean;
  /** Optional accessible override for plugin-defined connector names. */
  label?: string;
}

/** Theme-adaptive custom vector identity for a connector/source type. */
export const SourceMark = React.forwardRef<SVGSVGElement, SourceMarkProps>(
  ({ sourceType, decorative = false, label, className, ...props }, ref) => {
    const definition = SOURCE_MARK_BY_TYPE.get(sourceType) ?? FALLBACK_SOURCE_MARK;
    const accessibleLabel = label || definition.label;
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
        aria-label={decorative ? undefined : accessibleLabel}
        data-source-mark={definition.id}
        data-source-type={sourceType}
        {...props}
      >
        <MarkGeometry definition={definition} />
      </svg>
    );
  },
);
SourceMark.displayName = 'SourceMark';

