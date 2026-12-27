import * as React from 'react';
import { cn } from '@/lib/cn';

/**
 * Motionless geometry placeholder. Blocking waits use the shared LoadingState ring;
 * Skeleton only reserves the resolved control/row footprint behind that one motion
 * mark. Keeping it static avoids several competing shimmer regions on dense pages.
 */
const Skeleton = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn('relative overflow-hidden rounded-md bg-muted/75', className)}
    {...props}
    aria-hidden="true"
  />
));
Skeleton.displayName = 'Skeleton';

export { Skeleton };
