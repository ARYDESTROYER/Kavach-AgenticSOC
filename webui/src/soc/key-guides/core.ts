/**
 * Round 21 (KGD): what a host needs to show a key guide under a field, and nothing more:
 * the trigger (the steps load behind it) and the small guide index.
 *
 * Imported only by `soc/components/SecretField.tsx`, which re-exports it, and reached by
 * every host through `index.ts`, which re-exports it from there. So these modules share the
 * credential field's chunk, which every Settings route and the setup wizard's AI step
 * already load: a chunk of their own would add a name to the entry chunk's preload list and
 * an entry to several of its routes, and KGD may not grow the entry chunk (0 B, SIGNOFF W1).
 * `__tests__/chunk-home.test.ts` holds the import paths.
 */
export { GUIDE_TRIGGER_LABEL, KeyGuideTrigger, type KeyGuideTriggerProps } from './KeyGuideTrigger';
export { connectorHasGuide, findGuide, guidesForConnector, splitPatterns } from './lookup';
