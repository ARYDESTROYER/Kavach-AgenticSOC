/**
 * Round 19 SRC (sources SPEC 5.5): one Configuration section with its anchor, so a fix or
 * a link can open Configuration at "#feeds" or "#field-mapping". A heading (h3) and the
 * section's body; the anchor is the section element's id.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';

/** The heading level of a section: 2 on the source page, 3 inside an Add flow step. */
export const SectionLevelContext = React.createContext<2 | 3 | 4>(2);

export function SectionShell({
  id,
  title,
  description,
  actions,
  children,
  className,
}: {
  id: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const headingId = `section-${id}-title`;
  const level = React.useContext(SectionLevelContext);
  const Heading = `h${level}` as 'h2' | 'h3' | 'h4';
  return (
    <section
      id={`source-section-${id}`}
      aria-labelledby={headingId}
      className={cn('scroll-mt-24 space-y-4 border-t border-border pt-5 first:border-t-0 first:pt-0', className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <Heading id={headingId} className="text-base font-semibold text-foreground">
            {title}
          </Heading>
          {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export default SectionShell;
