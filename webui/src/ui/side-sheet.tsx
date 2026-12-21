/**
 * Side sheet kinds (Round 19 UIF, sweep finding 8): two kinds of right-hand sheet, one
 * behaviour each, so a record reader and a task never differ by accident.
 *
 *   inspector  Reading a record (an audit row, an event, a rule, a person). Non-modal from
 *              1280px: no scrim, a labelled region beside the live list, a click or focus
 *              outside never closes it (another row swaps the record), and Escape in a text
 *              field outside belongs to that field. Below 1280px it is modal (there is no
 *              room beside the list). Default width `record` (560px).
 *   task       Editing or confirming. Always modal: the dimmed scrim, focus trapped, a click
 *              outside dismisses. Default width `default` (448px); `lg` (672px) for a long
 *              form.
 *
 * Focus return (WCAG 2.4.3, both kinds): a sheet opened from a list row has no Radix
 * `Dialog.Trigger`, so Radix alone would drop focus on the page body when it closes. The sheet
 * remembers the element that had focus when it opened (and, beside the list, the last element
 * focused outside it while open, the row that swapped the record) and hands focus back to it
 * on close, while it is still on the page. A caller that returns focus itself prevents the
 * default in its own `onCloseAutoFocus`, as the Audit inspector does.
 *
 * `beside` (Round 20 CHATUI D14): a host that knows its own geometry decides an
 * inspector's modality itself. Given, it replaces the viewport rule (true: non-modal at any
 * width; false: modal); omitted, the 1280px rule holds. A task sheet ignores it. The chat's
 * step inspector passes it from the conversation zone it leaves uncovered.
 *
 *   <SideSheet kind="inspector" open={open} onOpenChange={setOpen}>
 *     <SideSheetContent aria-describedby={undefined}>
 *       <SheetTitle>Audit record</SheetTitle>
 *       ...
 *     </SideSheetContent>
 *   </SideSheet>
 *
 * `ui/sheet` stays the primitive (and the only one at first paint); this module is lazy.
 * The Audit inspector is the reference behaviour this generalises.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';

import { Sheet, SheetContent, type SheetContentProps, type SheetSize } from './sheet';

export type SheetKind = 'inspector' | 'task';

/** From this width an inspector sits beside the list, non-modal. */
export const INSPECTOR_MODELESS_QUERY = '(min-width: 1280px)';

/** The width each kind takes unless the content names one. */
export const SHEET_KIND_WIDTH: Record<SheetKind, SheetSize> = { inspector: 'record', task: 'default' };

function useMatches(query: string): boolean {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
      const list = window.matchMedia(query);
      list.addEventListener?.('change', onChange);
      return () => list.removeEventListener?.('change', onChange);
    },
    [query],
  );
  const read = React.useCallback(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
    [query],
  );
  return React.useSyncExternalStore(subscribe, read, () => false);
}

interface SideSheetState {
  kind: SheetKind;
  modal: boolean;
}

const SideSheetContext = React.createContext<SideSheetState>({ kind: 'task', modal: true });

/** The kind and modality of the side sheet around a component (a task sheet outside one). */
export function useSideSheet(): SideSheetState {
  return React.useContext(SideSheetContext);
}

/** Whether an inspector is non-modal at the current width (true from 1280px). */
export function useInspectorBeside(): boolean {
  return useMatches(INSPECTOR_MODELESS_QUERY);
}

export interface SideSheetProps extends Omit<React.ComponentPropsWithoutRef<typeof Sheet>, 'modal'> {
  kind: SheetKind;
  /**
   * An inspector beside its host (non-modal) or over it (modal), decided by the host from
   * its own geometry; omitted, the viewport rule (from 1280px). Ignored by a task sheet.
   */
  beside?: boolean;
}

/** The sheet root: decides the modality from the kind and the width (or the host's `beside`). */
export function SideSheet({ kind, beside, children, ...props }: SideSheetProps) {
  const viewportBeside = useInspectorBeside();
  const modal = kind === 'task' || !(beside ?? viewportBeside);
  const state = React.useMemo(() => ({ kind, modal }), [kind, modal]);
  return (
    <SideSheetContext.Provider value={state}>
      <Sheet modal={modal} {...props}>
        {children}
      </Sheet>
    </SideSheetContext.Provider>
  );
}

/** A focused text field outside the sheet owns Escape while an inspector sits beside it. */
function escapeBelongsToField(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]')) && !target.closest('[data-sheet-kind]');
}

/**
 * Where focus goes back when the sheet closes (see the module note): the opener, or beside the
 * list the last element focused outside the sheet while it was open.
 */
function useReturnFocus(modal: boolean) {
  const target = React.useRef<HTMLElement | null>(null);
  const open = React.useRef(false);
  React.useEffect(() => {
    if (modal) return undefined;
    const onFocusIn = (event: FocusEvent) => {
      const el = event.target;
      if (open.current && el instanceof HTMLElement && !el.closest('[data-sheet-kind]')) target.current = el;
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [modal]);
  return {
    /** On open, before Radix moves focus into the sheet: remember the opener. */
    remember() {
      open.current = true;
      const active = document.activeElement;
      target.current = active instanceof HTMLElement && active !== document.body ? active : null;
    },
    /** On close, when the caller returned focus itself: drop the remembered element. */
    forget() {
      open.current = false;
      target.current = null;
    },
    /** On close: focus the remembered element if it is still on the page (true when it did). */
    restore(): boolean {
      open.current = false;
      const el = target.current;
      target.current = null;
      if (!el || !el.isConnected) return false;
      el.focus();
      return document.activeElement === el;
    },
  };
}

export interface SideSheetContentProps extends Omit<SheetContentProps, 'side' | 'size'> {
  /** The width; default the kind's (`record` for an inspector, `default` for a task). */
  width?: SheetSize;
}

/** The sheet panel, always on the right, with its kind's width and outside behaviour. */
export const SideSheetContent = React.forwardRef<React.ElementRef<typeof SheetContent>, SideSheetContentProps>(
  ({ width, className, onInteractOutside, onEscapeKeyDown, onOpenAutoFocus, onCloseAutoFocus, ...props }, ref) => {
    const { kind, modal } = useSideSheet();
    const returnFocus = useReturnFocus(modal);
    return (
      <SheetContent
        ref={ref}
        side="right"
        size={width ?? SHEET_KIND_WIDTH[kind]}
        // Non-modal: a labelled region beside the live list (Radix names it by the title).
        // Modal: Radix's own dialog role (an explicit `role={undefined}` would erase it).
        {...(modal ? {} : { role: 'region' })}
        data-sheet-kind={kind}
        data-sheet-modal={modal ? 'true' : 'false'}
        className={cn(className)}
        onInteractOutside={(event) => {
          onInteractOutside?.(event);
          // Beside the list, a click or focus on another row swaps the record; it never
          // closes the inspector.
          if (!modal) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          onEscapeKeyDown?.(event);
          // Radix hears Escape on the whole document: in a text field beside the sheet it
          // belongs to the field (a search box clearing its draft).
          if (!modal && escapeBelongsToField(event.target)) event.preventDefault();
        }}
        onOpenAutoFocus={(event) => {
          // Focus is still on the opener here: Radix moves it into the sheet after this.
          returnFocus.remember();
          onOpenAutoFocus?.(event);
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented) {
            returnFocus.forget();
            return;
          }
          // Radix would focus a `Dialog.Trigger`, and with none (a row opened the sheet) the
          // page body; the remembered element wins while it is on the page.
          if (returnFocus.restore()) event.preventDefault();
        }}
        {...props}
      />
    );
  },
);
SideSheetContent.displayName = 'SideSheetContent';
