/**
 * Round 21 (SRC SPEC 4.9 and 6.4, KGD contract C1): the slot on the Browse connectors card
 * where a connector's key guides and setup text go. SRC creates the file and renders it in
 * `ConnectorDetail`; KGD owns its body: the connector's guides as labelled triggers, then
 * **How to connect** with its setup text (KGD-D7). No line in SRC's card files changes.
 */
import type { ConnectorManifest } from '@/lib/types';
import { ConnectorGuideList } from '@/soc/key-guides';

export function GuideSlot({ manifest }: { manifest: ConnectorManifest }) {
  return <ConnectorGuideList manifest={manifest} />;
}

export default GuideSlot;
