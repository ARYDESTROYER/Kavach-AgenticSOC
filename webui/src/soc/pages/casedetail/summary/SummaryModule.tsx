/**
 * One module of the case Summary (Round 17): the Overview's `Panel` (the tinted
 * borderless `.surface-panel`, a 14px semibold `h3` title under the case title's `h2`), so
 * every module has the same frame and the Summary reads as one calm surface.
 *
 * The title row carries at most one provenance tag (who produced what the module shows),
 * a quiet link to the tab that holds the whole of it, and at most one action. No card, no
 * border, no resting shadow, no icon chip, no tracked capitals (the console grammar).
 * Titles are Console words; the body renders case data as text nodes (#9).
 */
import * as React from 'react';
import { ArrowRight } from 'lucide-react';

import { Panel } from '@/design-system';
import { cn } from '@/lib/cn';
import type { Provenance } from '@/lib/types';

import { ProvenanceTag } from '@/soc/components/ProvenanceTag';

import type { SummaryModuleId } from './model';

export interface SummaryModuleProps {
  id: SummaryModuleId;
  title: string;
  /** Who produced what the module shows; omitted when its parts have different authors. */
  provenance?: Provenance | null;
  /** Muted words on the title's baseline. */
  caption?: React.ReactNode;
  /** The quiet link to the tab that holds the whole of it ({@link SummaryLink}). */
  link?: React.ReactNode;
  /** One control on the right of the title row. */
  action?: React.ReactNode;
  /** The column span classes (`summarySpans`). */
  className?: string;
  children: React.ReactNode;
}

export function SummaryModule({ id, title, provenance, caption, link, action, className, children }: SummaryModuleProps) {
  return (
    <Panel
      as="section"
      level={3}
      title={title}
      caption={
        <span className="inline-flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
          {provenance ? (
            <ProvenanceTag kind={provenance} className="self-center" />
          ) : (
            // A module without a tag keeps the tag's 18px box, so the titles of modules
            // side by side sit on one baseline (an empty, hidden strut).
            <span
              aria-hidden
              className="invisible inline-flex w-0 items-center self-center overflow-hidden border py-0.5 text-2xs leading-none"
              data-summary-tag-strut=""
            >
              <span className="size-3 shrink-0" />
            </span>
          )}
          {caption ? <span className="min-w-0">{caption}</span> : null}
        </span>
      }
      // A module without a link keeps the link's 24px row height, so the titles of
      // modules side by side sit on one line.
      aside={link ?? <span className="block h-6" aria-hidden data-summary-row-strut="" />}
      actions={action}
      data-summary-module={id}
      data-testid={`summary-${id}`}
      data-provenance-module={provenance ?? undefined}
      className={cn('flex min-w-0 flex-col', className)}
    >
      {children}
    </Panel>
  );
}

/**
 * The quiet in-module link (muted text, the foreground on hover, a 24px hit target, WCAG
 * 2.5.8): the "+N more" rows, the related cases and the sheet links at a module's foot.
 * The title row's links are {@link SummaryLink}, which adds the arrow.
 */
export const QUIET_LINK =
  'inline-flex min-h-6 items-center rounded-sm py-0.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * A module's quiet link: muted text with a trailing arrow that turns to the foreground on
 * hover, a 24px hit target (WCAG 2.5.8) and the shortcut of the tab it opens.
 */
export function SummaryLink({
  onClick,
  shortcut,
  children,
  testId,
}: {
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  shortcut?: string;
  children: React.ReactNode;
  testId?: string;
}) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-keyshortcuts={shortcut}
      data-testid={testId}
      className="inline-flex min-h-6 items-center gap-1 rounded-sm py-0.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
      <ArrowRight className="size-3" aria-hidden />
    </button>
  );
}
