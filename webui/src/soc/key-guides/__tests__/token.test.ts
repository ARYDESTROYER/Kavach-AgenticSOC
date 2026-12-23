import { describe, expect, it, vi } from 'vitest';

import { base64Url, generateToken } from '../token';

describe('generateToken (KGD-D11)', () => {
  it('is 43 base64url characters without padding', () => {
    const token = generateToken();
    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('differs between calls', () => {
    expect(generateToken()).not.toBe(generateToken());
  });

  it('reads 32 bytes from crypto.getRandomValues', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    generateToken();
    expect(spy).toHaveBeenCalledTimes(1);
    expect((spy.mock.calls[0][0] as Uint8Array).length).toBe(32);
    spy.mockRestore();
  });

  it('encodes base64url like the standard alphabet with - and _', () => {
    const bytes = new Uint8Array([251, 255, 191, 0, 1]);
    const standard = btoa(String.fromCharCode(...bytes)).replace(/=+$/, '');
    expect(base64Url(bytes)).toBe(standard.replace(/\+/g, '-').replace(/\//g, '_'));
  });
});
