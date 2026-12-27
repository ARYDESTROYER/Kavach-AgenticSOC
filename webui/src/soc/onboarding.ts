/**
 * Helpers the What's new welcome and the guided tours share (Round 21 TOUR-D16).
 *
 * The guided tour chunk must never load the release notes, so the helpers both need moved
 * here from `whats-new/notes.ts` and `whats-new/WhatsNewHost.tsx` (which re-export them):
 * whether the navigation offers a page to a viewer ({@link pageOpenable}), whether a route
 * shows one record ({@link opensRecord}), whether another modal surface is open
 * ({@link anotherDialogOpen}) and how long the landing page shows before the welcome
 * ({@link WHATS_NEW_OPEN_DELAY_MS}).
 *
 * Beside them, two pieces of state the one-time tour offer reads (TOUR-D3):
 *
 * - the browser tab flag ({@link markPushed}, {@link wasPushed}): set when the automatic What's
 *   new dialog opens and when the tour offer shows, so a tab gets at most one of them. A
 *   tab's session is the `sessionStorage` lifetime: it survives a reload and ends when the
 *   tab closes. Storage that is blocked reads as "not pushed";
 * - the What's new outcome of this page load ({@link settleWhatsNew},
 *   {@link whatsNewSettled}): `'opened'` when the automatic welcome opened, `'nothing'` when
 *   it had nothing to show, `null` until then. Memory only.
 *
 * Imported only by lazy modules (the What's new host and page, the tour engine); never by
 * the entry chunk.
 */
import { navDest, NAV_ITEMS, navVisible, type PageId } from './nav';

/** `resource:action` check, the shape `useAuth().hasPermission` has. */
export type HasPermission = (resource: string, action: string) => boolean;

/** After an update the page the person landed on shows first; the welcome follows. */
export const WHATS_NEW_OPEN_DELAY_MS = 1_500;

/**
 * True when the navigation would offer `page` to this viewer: the same visibility rule
 * as the rail (the row, or the child that opens the page, must pass `navVisible`).
 */
export function pageOpenable(page: string | null, has: HasPermission): page is PageId {
  if (!page) return false;
  for (const item of NAV_ITEMS) {
    if (item.id === page && !(item.children ?? []).some((child) => navDest(child) === page)) {
      return navVisible(item, has);
    }
    const child = (item.children ?? []).find((candidate) => navDest(candidate) === page);
    if (child) return navVisible(item, has) && navVisible(child, has);
  }
  return false;
}

/**
 * Route keys that open one record: a deep link to a task (a case, a report, a
 * conversation, a rule, an audit record, a runbook). The welcome and the tour offer never
 * cover one; they wait until the person reaches a page that is not one.
 */
const RECORD_KEYS = ['caseId', 'reportId', 'conversationId', 'messageId', 'rule', 'record', 'id'] as const;

export function opensRecord(opts: Partial<Record<(typeof RECORD_KEYS)[number], unknown>> | undefined): boolean {
  return RECORD_KEYS.some((key) => Boolean(opts?.[key]));
}

/**
 * True while any other modal surface is open (Radix dialogs and alert dialogs), or a
 * guided tour step shows: What's new waits for both.
 */
export function anotherDialogOpen(root: ParentNode = document): boolean {
  return Boolean(
    root.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-tour-step]',
    ),
  );
}

/** The browser tab flag's key for `user` (`default` with sign-in off). */
export const pushedKey = (user?: string | null): string => `soc.onboarding.pushed:${user || 'default'}`;

/** Record that this tab already pushed something at `user` (What's new or the tour offer). */
export function markPushed(user?: string | null): void {
  try {
    window.sessionStorage.setItem(pushedKey(user), '1');
  } catch {
    /* storage blocked: the offer rule then reads "not pushed" */
  }
}

/** True when this tab already pushed What's new or the tour offer at `user`. */
export function wasPushed(user?: string | null): boolean {
  try {
    return window.sessionStorage.getItem(pushedKey(user)) === '1';
  } catch {
    return false;
  }
}

export type WhatsNewOutcome = 'opened' | 'nothing';

let whatsNewOutcome: WhatsNewOutcome | null = null;

/** The automatic What's new host's outcome for this page load (set once it is known). */
export function settleWhatsNew(outcome: WhatsNewOutcome): void {
  whatsNewOutcome = outcome;
}

/** What the automatic What's new did on this page load, or `null` while it is pending. */
export function whatsNewSettled(): WhatsNewOutcome | null {
  return whatsNewOutcome;
}

/** Tests only: forget the outcome (a new page load). */
export function resetWhatsNewOutcome(): void {
  whatsNewOutcome = null;
}
