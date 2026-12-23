/**
 * Round 21 (KGD SPEC 5.9, contract C1): the guides of one connector on the Browse
 * connectors card (rendered by SRC's `sources/browse/GuideSlot.tsx`). Each connection field
 * with a ready guide gives one trigger labelled with the guide's title; then, for every
 * connector, its setup text under **How to connect** (KGD-D7). A connector this backend
 * cannot read yet says so first.
 */
import type { ConnectorManifest } from '@/lib/types';

import { guidesForConnector, KeyGuideTrigger } from '@/soc/components/SecretField';

import { HowToConnect } from './HowToConnect';
import { cannotReadYet, notReadYetText } from './read-support';

export function ConnectorGuideList({ manifest }: { manifest: ConnectorManifest }) {
  const guides = guidesForConnector(manifest);
  return (
    <div className="space-y-3" data-testid="connector-guide-list">
      {cannotReadYet(manifest) ? (
        <p className="text-sm text-warning-text" data-testid="connector-not-read-yet">
          {notReadYetText(manifest)}
        </p>
      ) : null}
      {guides.length ? (
        <ul className="space-y-1" aria-label="Key guides">
          {guides.map((entry) => (
            <li key={entry.guide}>
              <KeyGuideTrigger
                surface="source"
                id={manifest.source_type}
                field={entry.field ?? undefined}
                label={entry.title}
                headingLevel={4}
              />
            </li>
          ))}
        </ul>
      ) : null}
      <HowToConnect manifest={manifest} />
    </div>
  );
}

export default ConnectorGuideList;
