/**
 * Round 21 (KGD SPEC 5.9.2): one guide picture in the current theme, its lightbox and its
 * fallback. Pictures are same-origin files of the bundled Help Center
 * (`/docs/<line>/assets/guides/...`), never part of a chunk; width and height come from the
 * data, so a picture never shifts the layout. A picture is never shown wider than its own
 * width. A picture that fails to load is replaced by a muted line, and its Enlarge button
 * goes with it; the steps are complete without it.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import { docsAssetUrl } from '@/lib/docs-url';
import { CONSOLE_RELEASE_IDENTITY } from '@/lib/release';
import { useElementWidth } from '@/soc/hooks/useElementWidth';
import { useTheme } from '@/soc/theme';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/ui/dialog';

import type { KeyGuideFigure, KeyGuideImage } from './types';

export const PICTURE_MISSING = 'The picture is not available here. The steps are complete without it.';

/** A figure's own width in CSS pixels: the wider of its two theme files. */
export function figureWidth(figure: Pick<KeyGuideFigure, 'light' | 'dark'>): number {
  return Math.max(figure.light.width, figure.dark.width);
}

/** The figure's image for the current theme. */
export function useFigureImage(figure: KeyGuideFigure): { image: KeyGuideImage; src: string } {
  const { isDark } = useTheme();
  const image = isDark ? figure.dark : figure.light;
  return { image, src: docsAssetUrl(image.src, CONSOLE_RELEASE_IDENTITY.version) };
}

export interface GuideImageProps {
  figure: KeyGuideFigure;
  eager?: boolean;
  /** Told when the image fails, so the host can drop its Enlarge button. */
  onBroken?: (broken: boolean) => void;
  className?: string;
}

/** The picture itself, at most its own width; the missing line in its place on an error. */
export function GuideImage({ figure, eager = false, onBroken, className }: GuideImageProps) {
  const { image, src } = useFigureImage(figure);
  const [broken, setBroken] = React.useState<string | null>(null);
  const failed = broken === src;
  React.useEffect(() => {
    onBroken?.(failed);
  }, [failed, onBroken]);
  if (failed) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="key-guide-picture-missing">
        {PICTURE_MISSING}
      </p>
    );
  }
  return (
    // onError swaps a missing image for its line; it is not a user interaction.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <img
      src={src}
      alt={figure.alt}
      width={image.width}
      height={image.height}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      onError={() => setBroken(src)}
      style={{ maxWidth: `min(100%, ${image.width}px)` }}
      className={cn('block h-auto w-full rounded-md border border-border bg-card', className)}
      data-testid="key-guide-picture"
      data-figure-kind={figure.kind}
    />
  );
}

export interface GuideLightboxProps {
  figure: KeyGuideFigure | null;
  onOpenChange: (open: boolean) => void;
  /** Hands focus back to the control that opened it. */
  onCloseAutoFocus?: (event: Event) => void;
  /** Told when the picture fails, so the host can say once that the pictures are missing. */
  onBroken?: (broken: boolean) => void;
}

/** The dialog's padding and border around the picture: 20 px and 1 px a side. */
const LIGHTBOX_CHROME_PX = 42;

/**
 * The picture full size, which is its own size (KGD-D14): the dialog is as wide as the
 * picture (within 96vw), and on a screen narrower than the picture it keeps its own size in
 * an area the reader scrolls, never scaled down below its drawn text size (review KX-7).
 */
export function GuideLightbox({ figure, onOpenChange, onCloseAutoFocus, onBroken }: GuideLightboxProps) {
  return (
    <Dialog open={figure !== null} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-none gap-3 p-4 sm:p-5"
        style={figure ? { maxWidth: `min(96vw, ${figureWidth(figure) + LIGHTBOX_CHROME_PX}px)` } : undefined}
        onCloseAutoFocus={onCloseAutoFocus}
        data-testid="key-guide-lightbox"
      >
        {figure ? (
          <>
            <DialogTitle className="pr-8 text-sm">{figure.title}</DialogTitle>
            <DialogDescription className="sr-only">{figure.alt}</DialogDescription>
            <LightboxImage figure={figure} onBroken={onBroken} />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function LightboxImage({ figure, onBroken }: { figure: KeyGuideFigure; onBroken?: (broken: boolean) => void }) {
  const { image, src } = useFigureImage(figure);
  const [broken, setBroken] = React.useState(false);
  const [area, setArea] = React.useState<HTMLDivElement | null>(null);
  const areaWidth = useElementWidth(area);
  // The area scrolls only when the screen is narrower than the picture; only then is it a
  // named stop the keyboard can scroll (axe scrollable-region-focusable).
  const pans = areaWidth !== null && areaWidth < image.width;
  React.useEffect(() => {
    if (broken) onBroken?.(true);
  }, [broken, onBroken]);
  if (broken) return <p className="text-sm text-muted-foreground">{PICTURE_MISSING}</p>;
  return (
    <div
      ref={setArea}
      className="max-h-[75dvh] min-w-0 overflow-auto rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable area must take focus
      tabIndex={pans ? 0 : undefined}
      role={pans ? 'region' : undefined}
      aria-label={pans ? 'The picture at full size. Scroll to see all of it.' : undefined}
      data-testid="key-guide-lightbox-area"
    >
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <img
        src={src}
        alt={figure.alt}
        width={image.width}
        height={image.height}
        decoding="async"
        onError={() => setBroken(true)}
        // Its own size: never wider (KGD-D14) and never scaled down below it.
        style={{ width: `${image.width}px`, maxWidth: 'none' }}
        className="mx-auto block h-auto rounded-md border border-border"
        data-testid="key-guide-lightbox-picture"
      />
    </div>
  );
}
