/**
 * Round 21 (KGD contract C1): the place on a Browse connectors connector card where the key
 * guides go. SRC part 2 creates the file and renders it inside
 * `<div data-slot="connector-guides">`; KGD part 2 owns its body from then on
 * (`return <ConnectorGuideList manifest={manifest} />`). Until then it draws nothing.
 */
import type { ConnectorManifest } from '@/lib/types';

export function GuideSlot({ manifest }: { manifest: ConnectorManifest }) {
  void manifest;
  return null;
}

export default GuideSlot;
