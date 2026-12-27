/**
 * I43 (Round 21): the sign-in page's first paint waits for two lazy chunks it loads on mount
 * (`useChunk` in `pages/Login.tsx`): the drifting tiles (`LoginAuthBackdrop`) and Remember me
 * (`RememberMeControls`). A file whose cases wait for the form loads them once in a `beforeAll`,
 * so a case's one second wait for the form never covers their first, cold load.
 */
export async function loadSignInChunks(): Promise<void> {
  await Promise.all([
    import('@/soc/components/auth/LoginAuthBackdrop'),
    import('@/soc/components/auth/RememberMeControls'),
  ]);
}
