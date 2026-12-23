/**
 * Round 21 (KGD SPEC 5.9.1): **Where do I find this?** under a credential field, and the
 * region it opens in place. The trigger, the region and its name come from the small
 * generated index, so they exist before the guide's chunk loads and after it fails; the
 * steps, pictures and links are in the lazy `KeyGuidePanel` chunk.
 *
 * Closed means unreachable: a closed region is `inert` and `aria-hidden`, and once its
 * 150 ms collapse ends (at once under reduced motion) also `hidden`, so Tab never enters
 * it. Opening removes `hidden` first, then `inert` and `aria-hidden`, then runs the
 * transition. Closing keeps the panel mounted, so its state stays, and focus stays on the
 * trigger. A guide is help: it needs no grant, calls no API and records nothing.
 *
 * Imported through `core.ts` only (see there): its imports are modules first paint already
 * holds, so its chunk costs the entry chunk nothing.
 */
import * as React from 'react';
import { ChevronDown, TriangleAlert } from 'lucide-react';

import { cn } from '@/lib/cn';
import { CONSOLE_RELEASE_IDENTITY } from '@/lib/release';
import { LoadingState } from '@/design-system/loading';
import { usePrefersReducedMotion } from '@/soc/hooks/usePrefersReducedMotion';
import { Button } from '@/ui/button';

import { findGuide } from './lookup';
import type { GuidePatterns, GuideSurface, KeyGuideIndexEntry } from './types';

/*
 * A plain lazy import, not `retryingLoader` (a deviation from SPEC 5.9.1): no lazy chunk
 * uses that helper yet, so importing it here would make the entry chunk export it, 9 B
 * KGD may not add (SIGNOFF W1). A chunk that fails stays failed for the page's life, so
 * the failure line asks for a reload either way.
 */
const KeyGuidePanel = React.lazy(() => import('./KeyGuidePanel'));

/** The collapse time; the region is `hidden` once it ends. */
export const GUIDE_COLLAPSE_MS = 150;

export const GUIDE_TRIGGER_LABEL = 'Where do I find this?';

/**
 * The guide's frame, shared by the loading frame and the panel so the one becomes the other
 * without a change of edge or fill (UIL L2, review KX-17): the panel surface with a hairline,
 * which keeps an edge on a Settings row's panel of the same fill.
 */
export const GUIDE_FRAME = 'surface-panel rounded-lg border border-border';

export interface KeyGuideTriggerProps {
  surface: GuideSurface;
  id: string;
  field?: string;
  /**
   * Index patterns the Elasticsearch key guide may write into its code (KGD-D15), and whose
   * they are: the source's or, on Settings, Secret keys, the deployment's.
   */
  patterns?: GuidePatterns;
  /** Button text; **Where do I find this?** by default (Browse connectors passes the title). */
  label?: string;
  /** Heading level of the guide title inside the panel; 4 by default. */
  headingLevel?: 3 | 4 | 5;
  /** Shown on the trigger's line before it (a field's **Learn more**, review KX-13). */
  lead?: React.ReactNode;
  className?: string;
}

/** `inert` for React 18, where it is a plain attribute, not a typed prop. */
const inert = (on: boolean): Record<string, string> => (on ? { inert: '' } : {});

/**
 * The Help Center article of an index entry, for the line a failed chunk leaves: the same
 * address `docsArticleUrl` builds (`lib/docs-url.ts`), written here because importing that
 * module would put its chunk on every Settings route's preload list in the entry chunk.
 */
export function guideHelpUrl(entry: Pick<KeyGuideIndexEntry, 'help'>, version: string = CONSOLE_RELEASE_IDENTITY.version): string {
  const line = /^(\d+)\.(\d+)/.exec(version.trim());
  const [page, anchor] = entry.help.split('#', 2);
  return `/docs/${line ? `${line[1]}.${line[2]}` : 'development'}/${page.replace(/^\/+|\/+$/g, '')}/${anchor ? `#${anchor}` : ''}`;
}

/** Keeps the trigger and the Help Center link when the guide's chunk cannot load. */
class GuideChunkBoundary extends React.Component<{ help: string; children: React.ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    // A polite status with the warning glyph, as a Callout says it (review KX-11), so a
    // reader whose focus stays on the trigger hears that the steps did not load.
    return (
      <div
        role="status"
        className="flex gap-2.5 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
        data-testid="key-guide-failed"
      >
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-text" aria-hidden />
        <div className="space-y-1">
          <p className="text-foreground">The steps could not load. Reload the page to try again.</p>
          <a
            href={this.props.help}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open in Help Center<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </div>
    );
  }
}

export function KeyGuideTrigger({ surface, id, field, patterns, label, headingLevel = 4, lead, className }: KeyGuideTriggerProps) {
  const entry = findGuide(surface, id, field);
  const reduced = usePrefersReducedMotion();
  const regionId = React.useId();
  const [open, setOpen] = React.useState(false);
  // `shown` is the opposite of `hidden`; `expanded` drives the grid rows (the transition).
  const [shown, setShown] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);
  const collapseTimer = React.useRef<number | null>(null);

  const clearCollapse = React.useCallback(() => {
    if (collapseTimer.current !== null) {
      window.clearTimeout(collapseTimer.current);
      collapseTimer.current = null;
    }
  }, []);
  React.useEffect(() => clearCollapse, [clearCollapse]);

  // Opening: the region is shown (no `hidden`) and reachable before the rows grow, so the
  // transition runs from a laid out, collapsed region.
  React.useEffect(() => {
    if (!open || !shown || expanded) return undefined;
    if (reduced) {
      setExpanded(true);
      return undefined;
    }
    const frame = window.requestAnimationFrame(() => setExpanded(true));
    return () => window.cancelAnimationFrame(frame);
  }, [open, shown, expanded, reduced]);

  if (!entry) return null;

  const toggle = () => {
    clearCollapse();
    if (!open) {
      setMounted(true);
      setShown(true);
      setOpen(true);
      return;
    }
    setOpen(false);
    setExpanded(false);
    if (reduced) {
      setShown(false);
    } else {
      collapseTimer.current = window.setTimeout(() => {
        collapseTimer.current = null;
        setShown(false);
      }, GUIDE_COLLAPSE_MS);
    }
  };

  const button = (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="h-auto min-h-6 gap-1 px-0 py-0.5 text-xs"
      aria-expanded={open}
      aria-controls={regionId}
      onClick={toggle}
      data-testid="key-guide-trigger"
    >
      {label ?? GUIDE_TRIGGER_LABEL}
      <ChevronDown
        className={cn('transition-transform duration-150 motion-reduce:transition-none', open && 'rotate-180')}
        aria-hidden
      />
    </Button>
  );

  return (
    <div className={cn('min-w-0', className)} data-key-guide={entry.guide}>
      {lead ? <div className="flex flex-wrap items-center gap-x-4 gap-y-1">{lead}{button}</div> : button}
      {/* Named only while shown (review KGD2-C5): a closed region keeps no role or name, so
          a query by the field's own label never meets the guide's title. */}
      <div
        id={regionId}
        role={shown ? 'region' : undefined}
        aria-label={shown ? entry.title : undefined}
        aria-hidden={open ? undefined : 'true'}
        hidden={!shown}
        {...inert(!open)}
        className={cn(
          shown ? 'grid' : 'hidden',
          'transition-[grid-template-rows] duration-150 ease-out motion-reduce:transition-none',
          expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
        data-state={open ? 'open' : 'closed'}
      >
        <div className="min-h-0 overflow-hidden">
          {mounted ? (
            <div className="pt-2">
              <GuideChunkBoundary help={guideHelpUrl(entry)}>
                <React.Suspense
                  fallback={
                    <div className={cn(GUIDE_FRAME, 'min-h-32')} data-testid="key-guide-loading">
                      <LoadingState label="Loading the steps" layout="panel" className="min-h-32" />
                    </div>
                  }
                >
                  <KeyGuidePanel guideId={entry.guide} patterns={patterns} headingLevel={headingLevel} />
                </React.Suspense>
              </GuideChunkBoundary>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default KeyGuideTrigger;
