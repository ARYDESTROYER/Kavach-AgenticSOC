/**
 * The "Ask AI" chip for the event tables and the event sheet, loaded on demand so it never
 * becomes a shared chunk the entry chunk must name (see `AskAiChip.tsx`, "Loading"). The
 * load starts when this module loads; the chip renders once it has arrived, and never if
 * it cannot load (it is optional, so it fails soft). Permission and navigation come from
 * the shell when there is one.
 */
import * as React from 'react';

import type { AskAiChipProps } from '@/soc/components/AskAiChip';
import { useAuth } from '@/soc/auth';
import { useRoute } from '@/soc/router';

type AskAiChipModule = typeof import('@/soc/components/AskAiChip');
let loadedModule: AskAiChipModule | null = null;
const loading: Promise<AskAiChipModule | null> = import('@/soc/components/AskAiChip').then(
  (mod) => (loadedModule = mod),
  () => null,
);

/** A shell context, or null outside it (hook order stays stable: the hooks read first). */
function useOptional<T>(pick: () => () => T): T | null {
  try {
    return pick()();
  } catch {
    return null;
  }
}

export function LazyAskAi(props: AskAiChipProps) {
  const auth = useOptional(() => useAuth);
  const route = useOptional(() => useRoute);
  const [mod, setMod] = React.useState(loadedModule);
  React.useEffect(() => {
    if (mod) return undefined;
    let live = true;
    void loading.then((next) => {
      if (live && next) setMod(next);
    });
    return () => {
      live = false;
    };
  }, [mod]);
  return mod ? <mod.AskAiChip {...props} navigate={route?.navigate} hasPermission={auth?.hasPermission} /> : null;
}

export default LazyAskAi;
