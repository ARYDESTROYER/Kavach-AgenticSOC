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
import { useTheme } from '@/soc/theme';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/ui/dialog';

import type { KeyGuideFigure, KeyGuideImage } from './types';

export const PICTURE_MISSING = 'The picture is not available here. The steps are complete without it.';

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
}

/** The picture full size: its own size at most, within min(96vw, 1440px) and 75dvh. */
export function GuideLightbox({ figure, onOpenChange, onCloseAutoFocus }: GuideLightboxProps) {
  return (
    <Dialog open={figure !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[min(96vw,1440px)] gap-3 p-4 sm:p-5" onCloseAutoFocus={onCloseAutoFocus}>
        {figure ? (
          <>
            <DialogTitle className="pr-8 text-sm">{figure.title}</DialogTitle>
            <DialogDescription className="sr-only">{figure.alt}</DialogDescription>
            <LightboxImage figure={figure} />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function LightboxImage({ figure }: { figure: KeyGuideFigure }) {
  const { image, src } = useFigureImage(figure);
  const [broken, setBroken] = React.useState(false);
  if (broken) return <p className="text-sm text-muted-foreground">{PICTURE_MISSING}</p>;
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <img
      src={src}
      alt={figure.alt}
      width={image.width}
      height={image.height}
      decoding="async"
      onError={() => setBroken(true)}
      // Full size is the picture's own size, never wider (KGD-D14).
      style={{ maxWidth: `min(100%, ${image.width}px)` }}
      className="mx-auto block h-auto max-h-[75dvh] w-full rounded-md border border-border object-contain"
      data-testid="key-guide-lightbox-picture"
    />
  );
}
