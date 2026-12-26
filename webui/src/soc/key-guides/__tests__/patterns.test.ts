import { describe, expect, it } from 'vitest';

import { splitPatterns } from '../lookup';
import { applyPatterns, cleanPatterns } from '../patterns';

const BODY = '{\n  "names": ["all-logs-*"],\n  "privileges": ["read"]\n}';

describe('applyPatterns (KGD-D15, SPEC 5.9.4)', () => {
  it('writes the patterns in as a spaced list and says so', () => {
    expect(applyPatterns(BODY, 'all-logs-*', ['logs-*', 'all-logs-*'])).toEqual({
      body: '{\n  "names": ["logs-*", "all-logs-*"],\n  "privileges": ["read"]\n}',
      applied: true,
    });
  });

  it('applies the default alone (the new-source case)', () => {
    expect(applyPatterns(BODY, 'all-logs-*', ['all-logs-*'])).toEqual({ body: BODY, applied: true });
  });

  it('refuses quotes, backslashes, spaces, commas, too many and empty input', () => {
    for (const bad of [['lo"gs'], ['lo\\gs'], ['lo gs'], [''], [], Array.from({ length: 21 }, (_, i) => `p${i}-*`)]) {
      expect(applyPatterns(BODY, 'all-logs-*', bad).applied, JSON.stringify(bad)).toBe(false);
    }
    // A comma inside one entry is not a list: splitPatterns splits the text first.
    expect(applyPatterns(BODY, 'all-logs-*', ['a,b']).applied).toBe(false);
    expect(applyPatterns(BODY, 'all-logs-*', splitPatterns('a-*, b-*')).body).toContain('["a-*", "b-*"]');
  });

  it('leaves the body when the placeholder is missing or not set', () => {
    expect(applyPatterns('{"names": ["logs-*"]}', 'all-logs-*', ['x-*']).applied).toBe(false);
    expect(applyPatterns(BODY, null, ['x-*']).applied).toBe(false);
    expect(applyPatterns(BODY, 'all-logs-*', undefined).applied).toBe(false);
  });

  it('drops exclusions and cross-cluster patterns, and never writes a bare star', () => {
    expect(cleanPatterns(['-logs-debug*', 'remote:logs-*', 'logs-*'])).toEqual(['logs-*']);
    expect(applyPatterns(BODY, 'all-logs-*', ['-logs-debug*', 'remote:logs-*']).applied).toBe(false);
    expect(applyPatterns(BODY, 'all-logs-*', ['logs-*', '*'])).toEqual({ body: BODY, applied: false });
  });

  it('collapses duplicates in order', () => {
    expect(cleanPatterns([' a-* ', 'b-*', 'a-*'])).toEqual(['a-*', 'b-*']);
    expect(applyPatterns(BODY, 'all-logs-*', ['a-*', 'a-*']).body).toContain('["a-*"]');
  });
});
