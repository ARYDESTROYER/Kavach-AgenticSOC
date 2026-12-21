/**
 * The composer's CONTROL chip (Round 20 CHATUI D29, the first of the page's three token
 * styles): something the analyst presses that sets or opens a choice (the Read-only lock,
 * the Scope chip, the removable @-scope chips, the model chip). Filled and borderless, so
 * it reads as part of the composer's inset control row: 28px, 8px corners, `bg-muted`,
 * 12px medium text in the secondary foreground, the icon 13px and muted. Token colours
 * only; under increased contrast and forced colours it gains an edge.
 */
import { focusRing } from '@/lib/ui-recipes';

/** A clickable chip (button). */
export const chipButton =
  'inline-flex h-7 min-w-0 max-w-full shrink-0 items-center gap-1.5 rounded-md bg-muted px-2.5 ' +
  'text-xs font-medium text-secondary-foreground transition-colors duration-ui hover:bg-accent hover:text-foreground ' +
  'data-[state=open]:bg-accent data-[state=open]:text-foreground disabled:pointer-events-none disabled:opacity-50 ' +
  'contrast-more:border contrast-more:border-border-strong forced-colors:border forced-colors:border-[CanvasText] ' +
  '[&_svg]:size-[13px] [&_svg]:shrink-0 [&_svg]:text-muted-foreground ' +
  focusRing;

/** A static chip that holds a label and a remove button. */
export const chipStatic =
  'inline-flex h-7 min-w-0 max-w-full shrink-0 items-center gap-1 rounded-md bg-muted pl-2.5 pr-0.5 ' +
  'text-xs font-medium text-secondary-foreground contrast-more:border contrast-more:border-border-strong ' +
  'forced-colors:border forced-colors:border-[CanvasText] [&_svg]:size-[13px] [&_svg]:shrink-0';

/** The 24×24 remove target inside {@link chipStatic}. */
export const chipRemove =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors ' +
  'hover:bg-accent hover:text-foreground ' +
  focusRing;
