/**
 * The checks a second-factor code passes before it is sent (Round 17). A code that
 * cannot be right is named here and never sent, so it spends none of the attempts the
 * server counts (five per pending sign-in, and the account's lock).
 */

/** The sentence for an authenticator code that is not six digits yet, or null. */
export function otpCodeProblem(code: string): string | null {
  return code.replace(/\D/g, '').length === 6 ? null : 'Enter the 6-digit code.';
}

/** The sentence for a recovery code that is missing or not in the XXXX-XXXX form (eight
 *  hexadecimal characters once case, spaces and dashes are set aside, as the server reads
 *  it), or null when it is well formed. */
export function recoveryCodeProblem(code: string): string | null {
  const norm = code.replace(/[\s-]/g, '').toUpperCase();
  if (!norm) return 'Enter a recovery code.';
  return /^[0-9A-F]{8}$/.test(norm) ? null : 'Enter a recovery code in the form XXXX-XXXX.';
}
