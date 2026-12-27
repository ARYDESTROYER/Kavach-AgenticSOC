/**
 * Round 19 SRC (sources SPEC 5.1, 7.2): one reading of a source's state. Status words in
 * order (a key finding, a lost key and "Listening" included), the reason under the word,
 * the Last test cell with "Changed since", the key banners and "Need attention".
 */
import { describe, expect, it } from 'vitest';

import type { SourceHealthRow, SourceInstance } from '@/lib/types';
import {
  heldBackSentence,
  keyBanners,
  needsAttention,
  readLastTest,
  readSourceStatus,
  STATUS_ORDER,
  tabFromWord,
  tabsFor,
} from '../status';
import { heldBackFeedSentence } from '../page/tabs';

const SRC: SourceInstance = { id: 's1', source_type: 'elasticsearch', enabled: true, ingest_mode: 'pull' };
const PUSH: SourceInstance = { id: 'p1', source_type: 'webhook', enabled: true, ingest_mode: 'push_http' };

function row(patch: Partial<SourceHealthRow> = {}): SourceHealthRow {
  return {
    source_id: 's1',
    source_name: 'S1',
    source_type: 'elasticsearch',
    enabled: true,
    is_primary: false,
    ingest_mode: 'pull',
    kind: 'pull',
    can_browse: true,
    buffer_depth: 0,
    last_poll_millis: 0,
    ...patch,
  };
}

describe('readSourceStatus', () => {
  it('reads Disabled before anything else', () => {
    expect(readSourceStatus({ ...SRC, enabled: false }, row({ last_poll_ok: false })).word).toBe('Disabled');
  });

  it('reads Error with the key finding as its reason', () => {
    const r = readSourceStatus(
      SRC,
      row({
        last_poll_ok: true,
        status_reason: 'Its key has more access than Agentic SOC allows.',
        findings: [{ level: 'error', code: 'key_too_powerful', sentence: 'Its key has more access than Agentic SOC allows.' }],
      }),
    );
    expect(r).toMatchObject({ kind: 'error', word: 'Error', tone: 'critical' });
    expect(r.reason).toBe('Its key has more access than Agentic SOC allows.');
  });

  it('reads a lost key as Error with the server sentence', () => {
    const r = readSourceStatus(
      SRC,
      row({ findings: [{ level: 'error', code: 'credential_lost', sentence: 'Its key was lost when the backend restarted. Enter it again.' }] }),
    );
    expect(r.word).toBe('Error');
    expect(r.reason).toBe('Its key was lost when the backend restarted. Enter it again.');
  });

  it('reads a failed poll with the classified reason, else a fixed sentence', () => {
    expect(readSourceStatus(SRC, row({ last_poll_ok: false, status_reason: 'The server refused the connection.' })).reason).toBe(
      'The server refused the connection.',
    );
    expect(readSourceStatus(SRC, row({ last_poll_ok: false })).reason).toBe('The last poll failed.');
  });

  it('reads Silent with a reason, and a warning finding rides on Active', () => {
    expect(readSourceStatus(SRC, row({ silent: true, last_poll_ok: true })).word).toBe('Silent');
    const warn = readSourceStatus(
      SRC,
      row({ last_poll_ok: true, findings: [{ level: 'warning', code: 'window_truncated', sentence: 'The last correlation read stopped at the page limit.' }] }),
    );
    expect(warn).toMatchObject({ word: 'Active', warning: true, tone: 'warning' });
    expect(warn.reason).toBe('The last correlation read stopped at the page limit.');
  });

  it('reads a push source that received nothing as Listening, never a failure', () => {
    const r = readSourceStatus(PUSH, row({ source_id: 'p1', kind: 'push', receiver: { state: 'route', restarts: 0, auth_failures: 0 } }));
    expect(r).toMatchObject({ word: 'Listening', tone: 'neutral', reason: null });
  });

  it('orders problems first', () => {
    expect(STATUS_ORDER.error).toBeLessThan(STATUS_ORDER.silent);
    expect(STATUS_ORDER.silent).toBeLessThan(STATUS_ORDER.active);
    expect(STATUS_ORDER.active).toBeLessThan(STATUS_ORDER.disabled);
  });
});

describe('readLastTest', () => {
  const base = { finished_at: '2026-12-13T03:00:00Z', config_hash: 'aaaa', stale: false };
  it('names the result in words with counts', () => {
    expect(readLastTest(undefined).word).toBe('Not tested');
    expect(readLastTest(row({ last_test: { ...base, overall: 'ready', counts: {} } })).word).toBe('Ready');
    expect(readLastTest(row({ last_test: { ...base, overall: 'warnings', counts: { warn: 1 } } })).word).toBe('1 warning');
    expect(readLastTest(row({ last_test: { ...base, overall: 'problems', counts: { fail: 3 } } })).word).toBe('3 problems');
    expect(readLastTest(row({ last_test: { ...base, overall: 'incomplete', counts: {} } })).word).toBe('Incomplete');
  });
  it('says Changed since when the configuration hash differs or the report is stale', () => {
    expect(readLastTest(row({ config_hash: 'bbbb', last_test: { ...base, overall: 'ready', counts: {} } })).changed).toBe(true);
    expect(readLastTest(row({ config_hash: 'aaaa', last_test: { ...base, overall: 'ready', counts: {} } })).changed).toBe(false);
    expect(readLastTest(row({ last_test: { ...base, stale: true, overall: 'ready', counts: {} } })).changed).toBe(true);
  });
});

describe('banners and attention', () => {
  it('collects sources with a too-powerful key and with a lost key', () => {
    const rows = [
      row({ source_id: 'a', key_posture: { status: 'too_powerful', reasons: [], sentence: '', via: 'check' } }),
      row({ source_id: 'b', secret_lost: ['es_api_key'] }),
      row({ source_id: 'c' }),
    ];
    const { tooPowerful, lost } = keyBanners(rows);
    expect(tooPowerful.map((r) => r.source_id)).toEqual(['a']);
    expect(lost.map((r) => r.source_id)).toEqual(['b']);
  });
  it('counts Error, Silent and key findings as needing attention', () => {
    expect(needsAttention(SRC, row({ silent: true }))).toBe(true);
    expect(needsAttention(SRC, row({ last_poll_ok: true }))).toBe(false);
  });
});

describe('page tabs', () => {
  it('shows seven tabs for a pull source and five for a push source', () => {
    expect(tabsFor(false)).toEqual(['overview', 'feeds', 'fields', 'events', 'test', 'configuration', 'history']);
    expect(tabsFor(true)).toEqual(['overview', 'events', 'test', 'configuration', 'history']);
  });
  it('opens Overview for a word it does not know, or a pull-only tab on a push source', () => {
    expect(tabFromWord('test', false)).toBe('test');
    expect(tabFromWord('nonsense', false)).toBe('overview');
    expect(tabFromWord('feeds', true)).toBe('overview');
    expect(tabFromWord(undefined, false)).toBe('overview');
  });
});

describe('heldBackSentence (SRC2 C6)', () => {
  it('chooses the noun and the verb from one count, also with At least', () => {
    expect(heldBackSentence({ count: 1, atLeast: true })).toBe('At least 1 event dated in the future is held until its time.');
    expect(heldBackSentence({ count: 1, atLeast: false })).toBe('1 event dated in the future is held until its time.');
    expect(heldBackSentence({ count: 5, atLeast: true })).toBe('At least 5 events dated in the future are held until their time.');
  });

  it('uses the same rule on the Feeds tab', () => {
    const at = (s: string) => s;
    expect(heldBackFeedSentence({ count: 1, at_least: true, latest_at: null }, at)).toBe(
      'At least 1 event dated more than a minute ahead is held until its time.',
    );
    expect(heldBackFeedSentence({ count: 2, at_least: false, latest_at: 'noon' }, at)).toBe(
      '2 events dated more than a minute ahead are held until their time; the latest is dated noon.',
    );
  });
});
