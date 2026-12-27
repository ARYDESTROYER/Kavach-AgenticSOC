/**
 * Round 21 (KGD SPEC 5.9.2): one key guide, the lazy chunk behind **Where do I find this?**.
 *
 * The numbered steps are complete on their own; pictures are supplementary. From a 38rem
 * content box (measured on the panel, so the same guide reads right in a sheet, a Settings
 * row and a phone) the pictures sit in one viewer under the steps, each at its own width or
 * the viewer's, never wider; below it each step with a picture offers **See the picture**,
 * which opens it full size. Drawings say they are drawings; Console crops say they are from
 * this Console. The panel calls no API: it reads the generated guide data and same-origin
 * Help Center images only. Every string is trusted repository copy rendered as text, with
 * the two inline marks of `InlineMarks`.
 */
import * as React from 'react';
import { ChevronLeft, ChevronRight, Copy, ExternalLink, Images, Maximize2 } from 'lucide-react';
import { toast } from 'sonner';

import { Callout } from '@/design-system/callout';
import { cn } from '@/lib/cn';
import { copyText } from '@/lib/clipboard';
import { docsArticleUrl } from '@/lib/docs-url';
import { CONSOLE_RELEASE_IDENTITY } from '@/lib/release';
import { formatDay } from '@/lib/time';
import { useElementWidth } from '@/soc/hooks/useElementWidth';
import { usePrefersReducedMotion } from '@/soc/hooks/usePrefersReducedMotion';
import { useReturnFocus } from '@/soc/hooks/useReturnFocus';
import { InlineMarks } from './marks';
import { Button } from '@/ui/button';

import { GuideImage, GuideLightbox, PICTURE_MISSING, figureWidth } from './GuideFigure';
import rawGuides from './guides.gen.json';
import { applyPatterns } from './patterns';
import type { GuidePatterns, KeyGuide, KeyGuideFigure, KeyGuidesFile, KeyGuideStep } from './types';

const GUIDES = (rawGuides as KeyGuidesFile).guides;

/** The panel's content width from which pictures sit in a viewer (KGD-D14): 38rem. */
export const VIEWER_MIN_REM = 38;

function remPx(): number {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return 16;
  const size = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(size) && size > 0 ? size : 16;
}

/** The guide with this id from the generated data, or `null`. */
export function guideById(id: string): KeyGuide | null {
  return GUIDES.find((guide) => guide.id === id) ?? null;
}

/** "Checked on 22 Dec 2026 against ..." from a `YYYY-MM-DD` day (read at noon UTC). */
export function checkedOnText(guide: Pick<KeyGuide, 'verified_on' | 'verified_against'>): string {
  return `Checked on ${formatDay(`${guide.verified_on}T12:00:00Z`, { zone: 'utc' })} against ${guide.verified_against}.`;
}

/**
 * A picture's caption. A drawing's or this Console's picture title already names its step
 * ("Step 2: open API keys", "Step 6: paste the key into API key (read-only)"), so it is shown
 * as written; any other title is led by its step.
 */
export function pictureCaption(step: number, figure: Pick<KeyGuideFigure, 'title'>): string {
  return /^Step \d+:/.test(figure.title) ? figure.title : `Step ${step}. ${figure.title}`;
}

function figureNote(figure: KeyGuideFigure): string {
  return figure.kind === 'console' ? 'From this Console.' : 'A drawing of where things are, not a screenshot.';
}

const linkClass =
  'inline-flex items-center gap-1 rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** A viewer button at its end: dimmed, still focusable, and inert to a press. */
const END_BUTTON = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

function NewTab() {
  return <span className="sr-only"> (opens in a new tab)</span>;
}

function StepCode({ step, index, patterns }: { step: KeyGuideStep; index: number; patterns?: GuidePatterns }) {
  const code = step.code;
  if (!code) return null;
  const { body, applied } = applyPatterns(code.body, code.patterns, patterns?.values);
  const n = index + 1;
  const copy = async () => {
    if (await copyText(body)) toast.success('Copied');
    else toast.error('The code could not be copied. Select it and copy it instead.');
  };
  return (
    <div className="mt-2 space-y-1.5">
      <div className="relative rounded-md border border-border bg-muted/40">
        {/* A named, focusable region, so the code scrolls from the keyboard. */}
        {/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- a scrollable region must take focus (axe scrollable-region-focusable) */}
        <pre
          role="region"
          tabIndex={0}
          aria-label={`Code for step ${n}`}
          className="overflow-x-auto p-3 pr-20 font-mono text-xs leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid={`key-guide-code-${n}`}
        >
          <code>{body}</code>
        </pre>
        {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="absolute right-2 top-2 h-7 px-2"
          onClick={() => void copy()}
          aria-label={`Copy the code for step ${n}`}
        >
          <Copy aria-hidden />
          Copy
        </Button>
      </div>
      {applied ? (
        <p className="text-xs text-muted-foreground" data-testid="key-guide-patterns-line">
          {patterns?.of === 'deployment'
            ? 'Uses the index patterns this deployment reads.'
            : 'Uses the index patterns this source reads.'}
        </p>
      ) : null}
    </div>
  );
}

export interface KeyGuidePanelProps {
  guideId: string;
  patterns?: GuidePatterns;
  headingLevel?: 3 | 4 | 5;
}

export default function KeyGuidePanel({ guideId, patterns, headingLevel = 4 }: KeyGuidePanelProps) {
  const guide = guideById(guideId);
  const [root, setRoot] = React.useState<HTMLDivElement | null>(null);
  const width = useElementWidth(root);
  const reduced = usePrefersReducedMotion();
  const wide = width !== null && width >= VIEWER_MIN_REM * remPx();
  const pictures = React.useMemo(
    () =>
      (guide?.steps ?? []).flatMap((step, index) => (step.figure ? [{ step: index + 1, figure: step.figure }] : [])),
    [guide],
  );
  const [selected, setSelected] = React.useState(0);
  const [live, setLive] = React.useState('');
  // One picture that fails means the bundle has none (they all come from the same Help
  // Center files), so the viewer, its buttons and every See the picture go, and one line
  // says so under the steps (review KX-12).
  const [missing, setMissing] = React.useState(false);
  const [zoom, setZoom] = React.useState<{ step: number; figure: KeyGuideFigure } | null>(null);
  const viewerRef = React.useRef<HTMLElement | null>(null);
  const missingRef = React.useRef<HTMLParagraphElement | null>(null);
  // The viewer's picture box: Enlarge shows only while the picture is drawn narrower than
  // its own width, because full size is never wider than that (review KX-7).
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  const frameWidth = useElementWidth(frame);
  const opener = useReturnFocus();
  const onBroken = React.useCallback((failed: boolean) => {
    if (failed) setMissing(true);
  }, []);

  if (!guide) return null;
  const Heading = `h${headingLevel}` as 'h3' | 'h4' | 'h5';
  const current = pictures[Math.min(selected, Math.max(pictures.length - 1, 0))];

  const choose = (index: number) => {
    const next = Math.max(0, Math.min(index, pictures.length - 1));
    if (next === selected) return;
    setSelected(next);
    setLive(`Picture ${next + 1} of ${pictures.length}: step ${pictures[next].step}`);
  };

  // A picture the dialog could not load takes See the picture away while the dialog is open,
  // so focus then lands on the one line that says the pictures are missing.
  const openZoom = (event: React.MouseEvent<HTMLButtonElement>, picture: { step: number; figure: KeyGuideFigure }) => {
    opener.remember(event.currentTarget, { empty: () => missingRef.current });
    setZoom(picture);
  };

  const seePicture = (event: React.MouseEvent<HTMLButtonElement>, step: number) => {
    const index = pictures.findIndex((picture) => picture.step === step);
    if (index < 0) return;
    if (!wide) {
      openZoom(event, pictures[index]);
      return;
    }
    choose(index);
    viewerRef.current?.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  };

  const help = docsArticleUrl(guide.help, CONSOLE_RELEASE_IDENTITY.version);
  const atStart = selected <= 0;
  const atEnd = selected >= pictures.length - 1;
  const fullSize = current !== undefined && frameWidth !== null && frameWidth >= figureWidth(current.figure);

  return (
    <div
      ref={setRoot}
      // The trigger's loading frame draws the same edge and fill (`GUIDE_FRAME`, review KX-17).
      className="@container/keyguide surface-panel rounded-lg border border-border space-y-4 p-4 text-sm"
      data-testid="key-guide-panel"
      data-guide={guide.id}
      data-viewer={wide ? 'inline' : 'button'}
    >
      <div className="space-y-1">
        <Heading className="text-sm font-semibold text-foreground">
          {guide.title}
        </Heading>
        <p className="text-xs text-muted-foreground" data-testid="key-guide-stamp">
          {checkedOnText(guide)}
        </p>
      </div>

      {guide.warnings.length ? (
        <Callout intent="warning" role="note">
          <div className="space-y-1.5">
            {guide.warnings.map((warning, i) => (
              <p key={i}>
                <InlineMarks text={warning} />
              </p>
            ))}
          </div>
        </Callout>
      ) : null}

      <ol className="list-decimal space-y-3 pl-5 text-foreground marker:text-muted-foreground">
        {guide.steps.map((step, index) => (
          <li key={index} className="pl-1">
            <p className="leading-relaxed">
              <InlineMarks text={step.text} />
            </p>
            <StepCode step={step} index={index} patterns={patterns} />
            {step.figure && !missing ? (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="mt-1 h-auto min-h-6 gap-1 px-0 py-0.5 text-xs"
                aria-label={`See the picture for step ${index + 1}`}
                onClick={(event) => seePicture(event, index + 1)}
              >
                <Images aria-hidden />
                See the picture
              </Button>
            ) : null}
          </li>
        ))}
      </ol>

      {missing && pictures.length ? (
        <p ref={missingRef} tabIndex={-1} className="text-sm text-muted-foreground focus:outline-none" data-testid="key-guide-picture-missing">
          {PICTURE_MISSING}
        </p>
      ) : null}

      {/* Named after its guide (V-CON-2, I54): two guides open on one page, as on an
          Elasticsearch source's Configuration tab, are two landmarks of two names (axe
          landmark-unique). Never the heading alone: the trigger's region already has it. */}
      {wide && current && !missing ? (
        <section
          ref={viewerRef}
          aria-label={`Pictures, ${guide.title}`}
          className="space-y-2 rounded-lg border border-border bg-card p-3"
          data-testid="key-guide-viewer"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-sm font-medium text-foreground" data-testid="key-guide-caption">
              {pictureCaption(current.step, current.figure)}
            </p>
            <p className="text-xs text-muted-foreground">
              Picture {Math.min(selected, pictures.length - 1) + 1} of {pictures.length}
            </p>
          </div>
          <div ref={setFrame} data-testid="key-guide-picture-frame">
            <GuideImage
              key={`${current.step}`}
              figure={current.figure}
              eager={selected === 0}
              onBroken={onBroken}
              className="loading-land"
            />
          </div>
          <p className="text-xs text-muted-foreground">{figureNote(current.figure)}</p>
          {/* At either end the button is dimmed with aria-disabled, never disabled, so the
              focus that pressed it stays on it (review KX-2, WCAG 2.4.3). */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-disabled={atStart || undefined}
              className={END_BUTTON}
              onClick={() => (atStart ? undefined : choose(selected - 1))}
            >
              <ChevronLeft aria-hidden />
              Previous picture
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-disabled={atEnd || undefined}
              className={END_BUTTON}
              onClick={() => (atEnd ? undefined : choose(selected + 1))}
            >
              Next picture
              <ChevronRight aria-hidden />
            </Button>
            {fullSize ? null : (
              <Button type="button" variant="ghost" size="sm" onClick={(event) => openZoom(event, current)}>
                <Maximize2 aria-hidden />
                Enlarge
              </Button>
            )}
          </div>
        </section>
      ) : null}
      <span className="sr-only" aria-live="polite" data-testid="key-guide-live">
        {live}
      </span>

      <div className="flex flex-col items-start gap-1.5 border-t border-border pt-3">
        {guide.links.map((link) => (
          <a
            key={link.href}
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className={linkClass}
          >
            <ExternalLink className="size-3.5 shrink-0" aria-hidden />
            {link.publisher}: {link.label}
            <NewTab />
          </a>
        ))}
        {/* Every link here opens a new tab, so each leads with the same glyph and their text
            lines up (review KX-13). */}
        <a href={help} target="_blank" rel="noopener noreferrer" className={linkClass} data-testid="key-guide-help">
          <ExternalLink className="size-3.5 shrink-0" aria-hidden />
          Open in Help Center
          <NewTab />
        </a>
        {guide.see.map((see) => (
          <a
            key={see.id}
            href={docsArticleUrl(see.help, CONSOLE_RELEASE_IDENTITY.version)}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(linkClass, 'font-normal')}
          >
            <ExternalLink className="size-3.5 shrink-0" aria-hidden />
            See also: {see.title}
            <NewTab />
          </a>
        ))}
      </div>

      <GuideLightbox
        figure={zoom ? { ...zoom.figure, title: pictureCaption(zoom.step, zoom.figure) } : null}
        onOpenChange={(open) => (open ? undefined : setZoom(null))}
        onCloseAutoFocus={opener.onCloseAutoFocus}
        onBroken={onBroken}
      />
    </div>
  );
}
