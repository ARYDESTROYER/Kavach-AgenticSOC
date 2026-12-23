/**
 * Round 21 (SRC-D14, SPEC 6.4, PLAN D17): Browse connectors, the catalogue read only, wherever
 * Add source is not offered: in Demo mode, and for a viewer without Manage sources (the empty
 * Sources page included). A lazy chunk of its own, opened from the Sources page.
 *
 * A task sheet titled "Connectors" with the reason nothing can be connected here. Its body is
 * the same catalogue as Add a source; choosing a card shows its detail in the sheet, and "All
 * connectors" returns to the catalogue with focus on the card that was chosen (the catalogue
 * stays mounted, so its search is kept). Opening the sheet moves focus to its title; closing
 * returns focus to Browse connectors (the sheet remembers its opener). No request is made but
 * the $0 sample preview a manager may run; nothing is saved, ingested or audited.
 */
import * as React from 'react';

import type { ConnectorManifest } from '@/lib/types';
import { ConnectorPicker, connectorCardKey, presetCardKey } from '@/soc/components/ConnectorPicker';
import { LoadingState } from '@/design-system/loading';
import { SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';
import { SideSheet, SideSheetContent } from '@/ui/side-sheet';

import { serverHasPresets } from '../presets';
import { ConnectorDetail, type BrowseEntry } from './ConnectorDetail';

export const BROWSE_REASON_DEMO = 'Demo mode manages the sources, so nothing here can be connected now.';
export const BROWSE_REASON_PERMISSION = 'Ask a SOC administrator to connect one.';

export interface BrowseConnectorsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connectors: ConnectorManifest[];
  /** Why nothing can be connected here. */
  reason: 'demo' | 'permission';
  /** The viewer may run the $0 sample preview (`sources:manage`). */
  canPreview: boolean;
  /** The connector list is still loading (the catalogue waits instead of saying it is empty). */
  loading?: boolean;
  /** Source types the Demo's own sources use: their "Not built yet" entries say they are simulated. */
  simulatedTypes?: readonly string[];
}

function entryKey(entry: BrowseEntry): string {
  return entry.kind === 'preset' ? presetCardKey(entry.preset) : connectorCardKey(entry.manifest);
}

export default function BrowseConnectors({
  open,
  onOpenChange,
  connectors,
  reason,
  canPreview,
  loading = false,
  simulatedTypes,
}: BrowseConnectorsProps) {
  const [entry, setEntry] = React.useState<BrowseEntry | null>(null);
  const [returnTo, setReturnTo] = React.useState<string | null>(null);
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  const catalogueRef = React.useRef<HTMLDivElement>(null);
  const reasonText = reason === 'demo' ? BROWSE_REASON_DEMO : BROWSE_REASON_PERMISSION;

  React.useEffect(() => {
    if (!open) {
      setEntry(null);
      setReturnTo(null);
    }
  }, [open]);

  // "All connectors": focus goes back to the card that was chosen.
  React.useEffect(() => {
    if (entry || !returnTo) return;
    const card = catalogueRef.current?.querySelector<HTMLElement>(`[data-card-key="${CSS.escape(returnTo)}"]`);
    card?.focus();
    setReturnTo(null);
  }, [entry, returnTo]);

  return (
    <SideSheet kind="task" open={open} onOpenChange={onOpenChange}>
      <SideSheetContent
        width="xl"
        className="flex flex-col gap-0 p-0"
        data-testid="browse-connectors"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
      >
        <SheetHeader className="space-y-1 border-b border-border px-5 py-4">
          <SheetTitle ref={titleRef} tabIndex={-1} className="focus-visible:outline-none">
            Connectors
          </SheetTitle>
          <SheetDescription>What Agentic SOC can read or receive.</SheetDescription>
          {/* A detail's footer says the reason beside Connect, so the header leaves it out then. */}
          {entry ? null : (
            <p className="text-sm text-muted-foreground" data-testid="browse-reason">
              {reasonText}
            </p>
          )}
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div ref={catalogueRef} hidden={Boolean(entry)} className="p-4 sm:p-5">
            {loading && !connectors.length ? (
              <LoadingState layout="panel" shape="rows" shapeRows={6} label="Loading the connector catalogue" />
            ) : (
              <ConnectorPicker
                connectors={connectors}
                simulatedTypes={reason === 'demo' ? simulatedTypes : undefined}
                onSelect={(manifest) => setEntry({ kind: 'connector', manifest })}
                onSelectPreset={(preset, manifest) => setEntry({ kind: 'preset', preset, manifest })}
              />
            )}
          </div>
          {entry ? (
            <ConnectorDetail
              key={entryKey(entry)}
              entry={entry}
              reason={reasonText}
              canPreview={canPreview}
              sendCeiling={serverHasPresets(connectors)}
              onBack={() => {
                setReturnTo(entryKey(entry));
                setEntry(null);
              }}
            />
          ) : null}
        </div>
      </SideSheetContent>
    </SideSheet>
  );
}
