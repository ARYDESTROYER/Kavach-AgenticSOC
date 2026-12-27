/**
 * StartScreen: the new-chat start stack in its DOCKED form (SPEC-chat §3.9 to §3.11,
 * §5.2, §5.6; Round 20 CHATUI D22, 5.1 item 6).
 *
 *   [mark 32]
 *   Good afternoon, Aryan                                   h3, text-3xl
 *   Since 09:12 (UTC): 5 new cases (2 critical) and Wazuh…   or the capability line
 *   [tile][tile]                                             1 column of 3 below 560px,
 *   [tile][tile]                                             2 by 2 from 560px
 *   (Investigate) (Hunt) (Posture) (Report) (Learn the app) (All prompts)
 *
 * Since Round 20 the stack's state lives in `useStartStack` (the lifted controller) and
 * its two views in `workspace/StartLayout.tsx` (`StartHead`, `StartBody`), so the
 * Workspace can draw the same stack as a hero around the composer where it fits. This
 * component is the docked composition: given a `stack` (the Workspace's own controller)
 * it draws it; without one (a standalone render) it owns one. Every rule of the stack is
 * documented in `useStartStack.ts` and kept unchanged; the host (`Transcript`) anchors the
 * docked stack to the bottom of the conversation lane, directly above the docked composer.
 *
 * States (§3.11): loading (nothing shown, then skeletons), loaded, nothing allowed (no grid), read failed
 * ("Couldn't load suggestions." with Retry), switched off by the viewer (`starters`
 * null: no request was made). The cards are paused, with the composer's reason, while
 * a turn runs, a thread restores or a promptbook runs. Nothing here is a live region.
 */
import type { ChatContextInfo, ChatStarter } from '@/lib/types';
import { DockedStart, startGridClass, CAPABILITY_LINE, STARTERS_LOAD_ERROR } from '../workspace/StartLayout';
import { useStartStack, type StartStack } from './useStartStack';
import type { ChatStartersController } from './useChatStarters';

export { CAPABILITY_LINE, STARTERS_LOAD_ERROR, startGridClass };
export {
  GREETING_MIN_LANE_HEIGHT,
  HIDDEN_FOR_A_DAY,
  HIDE_TOAST_CLEARANCE_PX,
  HIDE_TOAST_MS,
  HIDE_TOAST_POSITION,
  STARTERS_SKELETON_DELAY_MS,
  TWO_COLUMNS_FROM,
  gridSpare,
  hideToastStyle,
  isUndoHideKey,
  skeletonQuestionLines,
  startGrid,
  starterHideKey,
  starterSlots,
  visibleCatchUp,
} from './useStartStack';

/** The box the card grid sits in, 20px under the catch-up line whatever the cards' heights. */
export const START_GRID_FLOOR_CLASS = 'mt-5';

export interface StartScreenProps {
  /** The tool catalogue (`/chat/context`): which category pills to show. */
  context: ChatContextInfo | null;
  /** The home starters; null when the viewer switched suggestions off (no request). */
  starters: ChatStartersController | null;
  /** The signed-in username (null when auth is off): the greeting's name. */
  principal?: string | null;
  /** A turn runs or a thread restores: cards and clauses are paused. */
  disabled?: boolean;
  /** A card or a catch-up clause was chosen (the host dispatches on its action). */
  onActivate: (starter: ChatStarter) => void;
  /** The keys of the cards on screen (the `viewed` event reports them). */
  onShownKeysChange?: (keys: string[]) => void;
  /** The Workspace's own controller (Round 20); omitted, the screen owns one. */
  stack?: StartStack | null;
  className?: string;
}

/** The screen with its own controller (a standalone render: tests, embeds). */
function OwnedStartScreen({ className, ...options }: Omit<StartScreenProps, 'stack'>) {
  const stack = useStartStack(options);
  return <DockedStart stack={stack} className={className} />;
}

export function StartScreen({ stack = null, className, ...options }: StartScreenProps) {
  if (stack) return <DockedStart stack={stack} className={className} />;
  return <OwnedStartScreen className={className} {...options} />;
}
