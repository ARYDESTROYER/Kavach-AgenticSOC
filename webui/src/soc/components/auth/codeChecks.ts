/**
 * The checks a second-factor code passes before it is sent (Round 17). A code that
 * cannot be right is named here and never sent, so it spends none of the attempts the
 * server counts (five per pending sign-in, and the account's lock).
 */

/**
 * How many digits an authenticator code has: the server's `mfa_digits` (the `mfa.digits`
 * setting, 6 to 8) when it sent one in that range, else six.
 */
export function otpLength(digits: unknown): number {
  return typeof digits === 'number' && Number.isInteger(digits) && digits >= 6 && digits <= 8 ? digits : 6;
}

/** The sentence for an authenticator code that does not have `length` digits yet, or null. */
export function otpCodeProblem(code: string, length = 6): string | null {
  return code.replace(/\D/g, '').length === length ? null : `Enter the ${length}-digit code.`;
}

/** The sentence for a recovery code that is missing or not in the XXXX-XXXX form (eight
 *  hexadecimal characters once case, spaces and dashes are set aside, as the server reads
 *  it), or null when it is well formed. */
export function recoveryCodeProblem(code: string): string | null {
  const norm = code.replace(/[\s-]/g, '').toUpperCase();
  if (!norm) return 'Enter a recovery code.';
  return /^[0-9A-F]{8}$/.test(norm) ? null : 'Enter a recovery code in the form XXXX-XXXX.';
}
