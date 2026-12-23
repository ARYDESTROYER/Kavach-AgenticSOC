/**
 * Round 21 (KGD-D7): a connector's `setup_help` in a closed **How to connect** disclosure.
 * Renders nothing when the manifest carries no setup text (an older plugin).
 */
import { BookOpen } from 'lucide-react';

import type { ConnectorManifest } from '@/lib/types';

import { SetupHelpText, setupHelpBlocks } from './SetupHelpText';

export function HowToConnect({ manifest }: { manifest: Pick<ConnectorManifest, 'setup_help'> }) {
  const text = manifest.setup_help;
  if (!setupHelpBlocks(text).length) return null;
  return (
    <details className="group rounded-md border border-border bg-muted/30 px-3 py-2" data-testid="how-to-connect">
      <summary className="flex cursor-pointer items-center gap-2 rounded-sm text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <BookOpen className="size-4 text-muted-foreground" aria-hidden />
        How to connect
      </summary>
      <SetupHelpText text={text} className="mt-2" />
    </details>
  );
}

export default HowToConnect;
