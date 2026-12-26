/**
 * Round 19 SRC (sources SPEC 5.4): "Add a source", the stepped flow in a task sheet (modal,
 * focus trapped, 896px wide). Closing with a draft asks "Discard this source? Nothing has
 * been saved." A lazy chunk of its own.
 */
import * as React from 'react';

import type { ConnectorManifest, SourceInstance, SourceRevision } from '@/lib/types';
import { ConfirmDialog } from '@/soc/components/ConfirmDialog';
import { SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';

import { AddSourceSteps } from './AddSourceSteps';

export interface AddSourceFlowProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connectors: ConnectorManifest[];
  existingIds: string[];
  defaultPrimary?: boolean;
  /** Round 21: the saved sources (two syslog sources never take one port, SRC-D6). */
  sources?: SourceInstance[];
  /**
   * After the save: the new source's id (the page opens on it) and the save's answer, whose
   * `demoted` (ruling I47) names the source a new primary source replaced, with its new revision.
   */
  onSaved: (sourceId: string, response: { sources?: SourceInstance[]; demoted?: SourceRevision[] }) => void;
  /** `events_routing.mode`, for the Events help (absent: signal). */
  routingMode?: string | null;
}

export default function AddSourceFlow({
  open,
  onOpenChange,
  connectors,
  existingIds,
  defaultPrimary,
  sources,
  onSaved,
  routingMode,
}: AddSourceFlowProps) {
  const [dirty, setDirty] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const close = (next: boolean) => {
    if (!next && dirty) {
      setConfirm(true);
      return;
    }
    onOpenChange(next);
  };
  return (
    <>
      <SideSheet kind="task" open={open} onOpenChange={close}>
        <SideSheetContent width="xl" className="flex flex-col gap-0 p-0" data-testid="add-source-flow">
          <SheetHeader className="border-b border-border px-5 py-4">
            <SheetTitle>Add a source</SheetTitle>
            <SheetDescription>Connect, test what it sees, choose the data, then save.</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1">
            <AddSourceSteps
              connectors={connectors}
              existingIds={existingIds}
              defaultPrimary={defaultPrimary}
              sources={sources}
              routingMode={routingMode}
              onDirtyChange={setDirty}
              onSaved={(id, response) => {
                setDirty(false);
                onSaved(id, response);
              }}
            />
          </div>
        </SideSheetContent>
      </SideSheet>
      <ConfirmDialog
        open={confirm}
        onOpenChange={(o) => !o && setConfirm(false)}
        title="Discard this source?"
        description="Nothing has been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => {
          setConfirm(false);
          setDirty(false);
          onOpenChange(false);
        }}
      />
    </>
  );
}
