/**
 * Round 21 (KGD-D7): a connector's `setup_help` in a closed **How to connect** disclosure.
 * Renders nothing when the manifest carries no setup text (an older plugin).
 *
 * Its summary keeps the disclosure grammar of the connector fields' **Show an example**
 * (review KX-10): the label, then a chevron that turns when it opens, no native marker. The
 * class string is the same literal as `DISCLOSURE_SUMMARY` in `sources/sections/fields.tsx`
 * (a test holds the two together), written here so neither module's chunk needs the other.
 */
import { BookOpen, ChevronDown } from 'lucide-react';

import type { ConnectorManifest } from '@/lib/types';

import { cannotReadYet } from './read-support';
import { omitLines, SetupHelpText, setupHelpBlocks } from './SetupHelpText';

/**
 * The setup text's line that says this backend cannot read the source yet. Where the
 * connector is one it cannot read, the host already says so above (the Connection section's
 * callout, the guide list's line), so How to connect leaves it out (review KX-16).
 */
export function isReadSupportLine(line: string): boolean {
  return /^This backend cannot read\b/.test(line);
}

export const HOW_TO_CONNECT_SUMMARY =
  'flex w-fit cursor-pointer list-none items-center gap-1 rounded-sm font-medium text-foreground ' +
  '[&::-webkit-details-marker]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function HowToConnect({ manifest }: { manifest: Pick<ConnectorManifest, 'setup_help' | 'read_support'> }) {
  const text = manifest.setup_help;
  const omit = cannotReadYet(manifest) ? isReadSupportLine : undefined;
  if (!omitLines(setupHelpBlocks(text), omit).length) return null;
  return (
    <details className="group rounded-md border border-border bg-muted/30 px-3 py-2 text-sm" data-testid="how-to-connect">
      <summary className={HOW_TO_CONNECT_SUMMARY}>
        <BookOpen className="mr-1 size-4 text-muted-foreground" aria-hidden />
        How to connect
        <ChevronDown
          className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden
        />
      </summary>
      <SetupHelpText text={text} omit={omit} className="mt-2" />
    </details>
  );
}

export default HowToConnect;
