/**
 * The one text size every chat text field takes (Round 20 CHATUI D4): 16px on a touch
 * screen or below the `sm` breakpoint, so focusing a field (the history search takes
 * focus as the phone's History sheet opens) never makes iOS Safari zoom the page; the
 * field's desktop size otherwise. The composer's own field is `text-lg` (16/24) at every
 * size. Literal, so Tailwind's compiler sees it.
 */
export const CHAT_FIELD_TEXT = 'text-lg sm:text-sm [@media(pointer:coarse)]:text-lg';
