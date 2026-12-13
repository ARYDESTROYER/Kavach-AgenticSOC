/**
 * "Trial a change" (Round 19 TRIAL, SPEC §5.1): the header control of a published runbook
 * with no working version and no trial. One menu, three ways into a trial, each a title and a
 * one-line description; a way that cannot be used now stays in the menu with its reason
 * (never hidden, so the publisher always sees how a trial starts):
 *
 * 1. Trial an edit: edit the steps, save a draft, then start its trial.
 * 2. Move back to trial: take the live version out of use and trial it (the dialog).
 * 3. Trial an earlier version: restore one as a draft from History, then start its trial.
 */
import * as React from 'react';
import { FlaskConical } from 'lucide-react';

import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';

import { NEEDS_MANAGE_TEXT, NO_EARLIER_VERSION_TEXT } from './text';

export interface TrialChooserProps {
  /** The live version (N), named in the Move back item. */
  liveVersion: number;
  /** The viewer may edit (`runbooks:manage`); Demo mode switches to Edit read only. */
  canEdit: boolean;
  /** Move back to trial can be used now, else the server's reason. */
  moveBack: { eligible: boolean; message: string };
  /** A superseded (earlier published) version exists to restore. */
  hasEarlier: boolean;
  onTrialEdit: () => void;
  onMoveBack: () => void;
  onEarlier: () => void;
  /** The trigger, so dialogs and sheets opened from the menu return focus to it. */
  triggerRef?: React.Ref<HTMLButtonElement>;
}

function Item({
  title,
  description,
  disabled,
  onSelect,
  testId,
}: {
  title: string;
  description: string;
  disabled: boolean;
  onSelect: () => void;
  testId: string;
}) {
  return (
    <DropdownMenuItem
      disabled={disabled}
      onSelect={onSelect}
      // A way that cannot be used keeps its words readable (the reason is the point).
      className="flex-col items-start gap-0.5 data-[disabled]:opacity-100"
      data-trial-choice={testId}
    >
      <span className={disabled ? 'font-medium text-muted-foreground' : 'font-medium text-foreground'}>{title}</span>
      <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{description}</span>
    </DropdownMenuItem>
  );
}

export function TrialChooser({ liveVersion, canEdit, moveBack, hasEarlier, onTrialEdit, onMoveBack, onEarlier, triggerRef }: TrialChooserProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={triggerRef} type="button" variant="outline" data-trial-chooser="">
          <FlaskConical aria-hidden />
          Trial a change
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>Trial a change</DropdownMenuLabel>
        <Item
          title="Trial an edit"
          description={canEdit ? 'Edit the steps, save a draft, then start its trial.' : NEEDS_MANAGE_TEXT}
          disabled={!canEdit}
          onSelect={onTrialEdit}
          testId="edit"
        />
        <Item
          title="Move back to trial"
          description={
            moveBack.eligible
              ? `Take v${liveVersion.toLocaleString()} out of use and trial it against what new cases get meanwhile.`
              : moveBack.message
          }
          disabled={!moveBack.eligible}
          onSelect={onMoveBack}
          testId="move-back"
        />
        <Item
          title="Trial an earlier version"
          description={hasEarlier ? 'Restore an earlier version as a draft, then start its trial.' : NO_EARLIER_VERSION_TEXT}
          disabled={!hasEarlier}
          onSelect={onEarlier}
          testId="earlier"
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default TrialChooser;
