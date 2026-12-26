/**
 * Round 19 SRC (sources SPEC 5.4 "Wizard", F7): the setup wizard's Data sources step embeds
 * the same stepped flow as the Sources page, with the props the retired SourceEditor took
 * (`connectors`, `existing`, `defaultPrimary`, `onSaved`, `onCancel`), so the wizard changes
 * only its lazy import. "Edit" opens Connect with the saved values (a secret reads "Saved"
 * or "Enter again (lost at restart)"); the wizard's "Skip for now" stays the wizard's.
 */

import { api } from "@/lib/api";
import type { ConnectorManifest, SourceInstance, SourceRevision } from "@/lib/types";
import { useDemoGuard } from "@/soc/demo";
import {
  primaryConfirmed,
  PRIMARY_PULL_ONLY,
} from "@/soc/pages/sources-primary";
import * as React from "react";

import { Button } from "@/ui/button";
import { LoadingState } from '@/design-system/loading';

/**
 * The steps load as their own chunk: the wizard is on the entry path, and a static import
 * here would list every chunk of the flow in the entry's preload map (D36).
 */
const AddSourceSteps = React.lazy(() =>
  import("./AddSourceSteps").then((m) => ({ default: m.AddSourceSteps })),
);

/** What to tell the person after a save: only what the server's answer confirmed. */
export interface SourceSaveNotice {
  tone: "success" | "warning";
  text: string;
}

/** A real source added while Demo mode is on: saved, but listed only after Demo ends. */
export const SOURCE_SAVED_IN_DEMO =
  "Saved. Real sources appear here after Demo mode is turned off.";

/** The notice for a save, read from the save's returned list (the server is the authority). */
export function sourceSaveNotice(
  response: { sources?: SourceInstance[] } | null | undefined,
  sourceId: string,
  {
    primaryRequested,
    demo,
    savedOff,
  }: { primaryRequested: boolean; demo: boolean; savedOff?: boolean },
): SourceSaveNotice {
  if (!response?.sources?.some((s) => s.id === sourceId)) {
    return {
      tone: "warning",
      text: "The server did not confirm the save. Refresh to check.",
    };
  }
  if (demo) return { tone: "success", text: SOURCE_SAVED_IN_DEMO };
  if (savedOff)
    return {
      tone: "success",
      text: "Source saved turned off. Test it again when the cluster is reachable.",
    };
  if (!primaryRequested) return { tone: "success", text: "Source saved" };
  return primaryConfirmed(response, sourceId)
    ? { tone: "success", text: "Source saved. It is the primary source." }
    : { tone: "warning", text: `Source saved. ${PRIMARY_PULL_ONLY}` };
}

export interface SourceEditorProps {
  connectors: ConnectorManifest[];
  existing?: SourceInstance;
  defaultPrimary?: boolean;
  onSaved: (notice: SourceSaveNotice) => void;
  onCancel?: () => void;
  /** Whether the flow holds unsaved input (the wizard keeps its own leave guard). */
  onDirtyChange?: (dirty: boolean) => void;
  /** When the wizard opened the flow (epoch ms): its loaders continue that wait (Round 21, UIL). */
  startedAt?: number;
  /**
   * Round 21 (SRC-D6): the saved sources, so a syslog port already taken is refused before the
   * save. When absent the flow reads the list itself, so the wizard needs no change.
   */
  sources?: SourceInstance[];
  /**
   * Ruling I65: the wizard's own list setter. Each source the save demoted from primary is put in
   * the wizard's list with its new revision, as the Sources list does (I47), so an Edit opened on
   * the demoted row before the list read after the save lands is accepted. It updates the
   * wizard's list only: the flow's checks keep the list it read when it opened (NP-SRC-P7-V1-3).
   */
  setSources?: React.Dispatch<React.SetStateAction<SourceInstance[]>>;
}

/**
 * The list with each source a save demoted from primary no longer primary, at its new revision;
 * the same list when it holds none of them, so a list the wizard's step reads by identity (the
 * rows it hides as removed) is left as it is.
 */
export function withDemoted(list: SourceInstance[], demoted: readonly SourceRevision[]): SourceInstance[] {
  let changed = false;
  const next = list.map((s) => {
    const d = demoted.find((x) => x.id === s.id);
    if (!d) return s;
    changed = true;
    return { ...s, is_primary: false, updated_at: d.updated_at };
  });
  return changed ? next : list;
}

export function WizardSourceFlow({
  connectors,
  existing,
  defaultPrimary,
  onSaved,
  onCancel,
  onDirtyChange,
  startedAt,
  sources,
  setSources,
}: SourceEditorProps) {
  const demo = useDemoGuard().active;
  const [listed, setListed] = React.useState<SourceInstance[] | undefined>(sources);
  const [routingMode, setRoutingMode] = React.useState<string | null>(null);
  // SRC2 C5: the Events help says how this deployment routes. Loaded on use, so the wizard's
  // chunk keeps its imports; a failed read (no `cases:read`) reads as signal routing.
  React.useEffect(() => {
    let live = true;
    import("@/lib/api-events-routing")
      .then((m) => m.getEventsRouting())
      .then((res) => {
        if (live) setRoutingMode(res?.mode ?? null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  React.useEffect(() => {
    if (sources) {
      setListed(sources);
      return undefined;
    }
    let live = true;
    api
      .listSources()
      .then((res) => {
        if (live) setListed(res.sources);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [sources]);
  return (
    <div
      className="overflow-hidden rounded-lg border border-border bg-card"
      data-testid="wizard-source-flow"
    >
      <React.Suspense
        fallback={<LoadingState layout="panel" label="Loading the Add a source step" startedAt={startedAt} />}
      >
        <AddSourceSteps
          connectors={connectors}
          existingIds={[]}
          existing={existing ?? null}
          defaultPrimary={defaultPrimary}
          headingLevel={3}
          sources={listed}
          routingMode={routingMode}
          onDirtyChange={onDirtyChange}
          onSaved={(id, response, savedOff) => {
            const demoted = response.demoted;
            if (setSources && demoted?.length) setSources((list) => withDemoted(list, demoted));
            onSaved(
              sourceSaveNotice(response, id, {
                primaryRequested: Boolean(
                  defaultPrimary || existing?.is_primary,
                ),
                demo,
                savedOff,
              }),
            );
          }}
        />
      </React.Suspense>
      {onCancel ? (
        <div className="border-t border-border px-4 py-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export default WizardSourceFlow;
