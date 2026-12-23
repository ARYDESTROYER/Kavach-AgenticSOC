/**
 * The confirm before a different selection method is chosen (Round 21, R21-RBS SPEC 8.2 and
 * 9.2): saving another method ends every running runbook trial (D7), so the dialog lists the
 * trials the viewer may open and counts the others, so the list is never shorter than what the
 * save ends. When the list cannot be read it says trials, if there are any, end. Confirm updates
 * the page's unsaved settings; Cancel keeps the previous card. Focus starts on Cancel and
 * returns to the radio group.
 *
 * Trial titles are Published runbook text, rendered as text (#9). Nothing here writes: the
 * page's Save does, and the server ends the trials after it, audited first (#2).
 */
import * as React from 'react';

import type { RunbookSelectionMethod, RunbookSelectionTrialsAffected } from '@/lib/types-runbooks';
import { ConfirmDialog } from '@/soc/components/ConfirmDialog';

import {
  CONFIRM_ACTION,
  CONFIRM_COMPARISON_CONTINUES,
  CONFIRM_TITLE,
  CONFIRM_UNREADABLE,
  confirmCancel,
  confirmFromTo,
  confirmHiddenLine,
  confirmLead,
  confirmTrialLine,
} from './method-words';

export interface ConfirmMethodChangeProps {
  open: boolean;
  from: RunbookSelectionMethod;
  to: RunbookSelectionMethod;
  /** The trials a change would end; null when they could not be read. */
  affected: RunbookSelectionTrialsAffected | null;
  /** Change the method in the page's unsaved settings (the dialog then closes). */
  onConfirm: () => void;
  /** The dialog closed, confirmed or not (Cancel, Escape): the previous card stays chosen. */
  onClose: () => void;
  /** The radio group, where focus returns when the dialog closes. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

/** Whether the confirm is needed: trials would end, or nobody can tell (an unreadable list). */
export function confirmNeeded(affected: RunbookSelectionTrialsAffected | null): boolean {
  if (!affected) return true;
  if (affected.demo) return false;
  return affected.total > 0;
}

export function ConfirmMethodChange({ open, from, to, affected, onConfirm, onClose, returnFocusRef }: ConfirmMethodChangeProps) {
  const listed = affected?.trials ?? [];
  const hidden = affected ? Math.max(0, affected.hidden) : 0;
  const description = affected ? (
    <>
      <p>{confirmLead(from, to)}</p>
      {listed.length || hidden ? (
        <ul className="list-disc space-y-0.5 pl-5" data-confirm-trials="">
          {listed.map((trial) => (
            <li key={`${trial.runbook_id}-${trial.version}`} className="[overflow-wrap:anywhere]">
              {confirmTrialLine(trial.title || trial.runbook_id, trial.version)}
            </li>
          ))}
          {hidden ? <li data-confirm-hidden="">{confirmHiddenLine(hidden, listed.length)}</li> : null}
        </ul>
      ) : null}
      <p>{CONFIRM_COMPARISON_CONTINUES}</p>
    </>
  ) : (
    <>
      <p>{`${confirmFromTo(from, to)} ${CONFIRM_UNREADABLE}`}</p>
      <p>{CONFIRM_COMPARISON_CONTINUES}</p>
    </>
  );
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={CONFIRM_TITLE}
      richDescription
      description={description}
      confirmLabel={CONFIRM_ACTION}
      cancelLabel={confirmCancel(from)}
      returnFocusRef={returnFocusRef}
      onConfirm={onConfirm}
    />
  );
}

export default ConfirmMethodChange;
