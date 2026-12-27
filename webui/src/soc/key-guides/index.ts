/**
 * Round 21 (KGD SPEC 5.9): the key guides. Hosts import from here; the guide data and the
 * panel load lazily behind each trigger, so nothing here reaches first paint (KGD-D23).
 *
 * The trigger and the index lookup come through `SecretField.tsx`, which re-exports
 * `core.ts`, so they live in the credential field's chunk (see `core.ts`). The rest is only
 * for the connector forms.
 */
export {
  GUIDE_TRIGGER_LABEL,
  KeyGuideTrigger,
  connectorHasGuide,
  findGuide,
  guidesForConnector,
  splitPatterns,
  type KeyGuideTriggerProps,
} from '@/soc/components/SecretField';
export { ConnectorGuideList } from './ConnectorGuideList';
export { HowToConnect } from './HowToConnect';
export { SetupHelpText } from './SetupHelpText';
export { GeneratedSecret } from './GeneratedSecret';
export { generateToken } from './token';
export { cannotReadYet, notReadYetText, NOT_READ_YET_TITLE } from './read-support';
export type { GuidePatterns, GuideSurface, KeyGuideIndexEntry } from './types';
