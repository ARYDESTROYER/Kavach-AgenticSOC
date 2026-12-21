/**
 * Round 19 (EVT SPEC 5.10): the explorer's URL state. `q`, `from`, `to`, `view` and `ev`
 * round trip through the router; every Round 14 and 18 key is rewritten once into `q`
 * through the one serialiser; the calendar ranges pass the widened `navTime`.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { optsFromHash, pageHash } from '@/soc/router';

import { explorerOpts, parseEv, parseView, readExplorerUrl, viewText } from '../explorer-url';
import { legacyQuery, parseLogsDeepLink } from '../legacy-link';

const NOW = Date.UTC(2026, 11, 13, 3, 0, 0);
const DEFAULTS = { from: 'now-1h', to: 'now' };
const read = (opts: Record<string, string>) => readExplorerUrl(opts, DEFAULTS, NOW, 'utc');

afterEach(() => {
  window.location.hash = '';
});

describe('explorer URL state', () => {
  it('round trips q, the window, view and ev through the router', () => {
    const opts = explorerOpts({ q: '@ip:"10.40.1.42" AND event.outcome:failure', from: 'now-14d', to: 'now' }, {
      view: viewText({ columns: ['time', 'source', 'field:event.code', 'message'], sort: 'asc' }),
      ev: 'demo-elastic|logs-demo-ecs-events-2026.12.13|demo-es-4475',
    });
    window.location.hash = pageHash('logs', opts);
    const back = optsFromHash();
    expect(back).toEqual(opts);
    const state = read(back as Record<string, string>);
    expect(state.q).toBe('@ip:"10.40.1.42" AND event.outcome:failure');
    expect(state.view).toEqual({ columns: ['time', 'source', 'field:event.code', 'message'], sort: 'asc' });
    expect(state.ev).toEqual({ source_id: 'demo-elastic', index: 'logs-demo-ecs-events-2026.12.13', id: 'demo-es-4475' });
    expect(state.rewrite).toBeNull();
  });

  it.each(['now/d', 'now-1d/d', 'now/w', 'now-1w/w', 'now/M', 'now-15s'])('accepts the calendar bound %s', (bound) => {
    window.location.hash = pageHash('logs', { from: bound, to: 'now' });
    expect(optsFromHash()?.from).toBe(bound);
    expect(read({ from: bound, to: 'now' }).from).toBe(bound);
  });

  it('falls back on a bad bound, and narrows a window past 90 days', () => {
    expect(read({ from: 'yesterday', to: 'now' })).toMatchObject({ from: 'now-1h', to: 'now' });
    expect(read({ from: 'now-180d', to: 'now' })).toMatchObject({ from: 'now-90d', requestedFrom: 'now-180d' });
  });

  it('rewrites every legacy key once into q through the serialiser', () => {
    const state = read({
      sourceId: 'demo-elastic',
      rule: 'Port scan "web"',
      severity: 'high',
      logEntity: '198.51.100.77',
      logEntityKind: 'ip',
      logEntityRole: 'source',
      logQuery: 'failed password',
      from: 'now-3d',
    });
    expect(state.q).toBe(
      '@source:"demo-elastic" AND @ip.source:"198.51.100.77" AND @rule:"Port scan \\"web\\"" AND @level:"high" AND "failed password"',
    );
    expect(state.rewrite).toEqual({ opts: { q: state.q, from: 'now-3d', to: 'now' }, dropped: false });
    expect(legacyQuery({ query: null, from: null, to: null, sourceId: null, severityGte: 'medium' }).q).toBe('@level>=medium');
    // A role on a kind without directions is dropped, the value kept.
    expect(read({ logEntity: 'ws-0142', logEntityKind: 'host', logEntityRole: 'source' }).q).toBe('@host:"ws-0142"');
  });

  it('reads an alerts breakdown level link as the alerts role and refuses any other role (NP-4)', () => {
    // A chat level drill of an alerts count: the level and the window with the alerts role.
    const opts = { severity: 'critical', logRole: 'alerts', from: '2026-12-06T03:00:00.000Z', to: '2026-12-13T03:00:00.000Z' };
    window.location.hash = pageHash('logs', opts);
    expect(optsFromHash()?.logRole).toBe('alerts');
    const state = read(opts);
    expect(state.q).toBe('@role:"alerts" AND @level:"critical"');
    expect(state.rewrite?.dropped).toBe(false);
    // The rule of a level keeps the role (the opened level's rule rows).
    expect(read({ ...opts, rule: 'RDP brute-force attempt' }).q).toBe(
      '@role:"alerts" AND @rule:"RDP brute-force attempt" AND @level:"critical"',
    );
    // `events` also holds records whose feed declares no role: never a record kind.
    expect(parseLogsDeepLink({ severity: 'high', logRole: 'events' }, NOW)).toBeNull();
    window.location.hash = pageHash('logs', { severity: 'high', logRole: 'events' });
    expect(optsFromHash()?.logRole).toBeUndefined();
  });

  it('keeps the 90-day narrowing of a legacy link and notes a part it could not write', () => {
    const link = parseLogsDeepLink({ rule: 'r', from: '2026-01-01T00:00:00Z', to: '2026-10-01T00:00:00Z' }, NOW);
    expect(link?.requestedFrom).toBe('2026-01-01T00:00:00Z');
    const state = read({ rule: 'r', from: '2026-01-01T00:00:00Z', to: '2026-10-01T00:00:00Z' });
    expect(state.requestedFrom).toBe('2026-01-01T00:00:00Z');
    expect(state.rewrite?.opts.from).toBe('2026-01-01T00:00:00Z');
    // A malformed legacy link is ignored whole, with the note.
    expect(read({ sourceId: 'bad id with spaces' }).rewrite?.dropped).toBe(true);
  });

  it('refuses a view or an event key it does not know', () => {
    expect(parseView('cols=time,bogus')).toBeNull();
    expect(parseView('cols=time;sort=sideways')).toBeNull();
    expect(parseView('cols=field:a..b')).toBeNull();
    expect(parseView('cols=time,message')).toEqual({ columns: ['time', 'message'], sort: 'desc' });
    expect(parseEv('no-bars')).toBeNull();
    expect(parseEv('src||id-1')).toEqual({ source_id: 'src', index: null, id: 'id-1' });
    expect(parseEv('src|idx|id|with|bars')).toEqual({ source_id: 'src', index: 'idx', id: 'id|with|bars' });
  });
});
