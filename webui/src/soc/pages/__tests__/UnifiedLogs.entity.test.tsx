/**
 * Round 18 (LOGQ SPEC §6): a chat entity answer's "Open in Logs" opens Logs on the SAME
 * population: `#/logs?logEntity=…&logEntityKind=…[&logEntityRole=…]&from=…&to=…`. The
 * router keeps the keys in the hash, the page re-validates them (a kind or a role with
 * no value, or a value with no kind, ignores the whole link), sends `entity`,
 * `entity_kind` and `entity_role` to `GET /api/logs`, and shows the filter as one
 * removable chip ("IP is 198.51.100.77, any role"). The value is untrusted text.
 *
 * The Message column (UI/UX item 15) is the widest: Source takes 10rem with its short
 * name, and a message reads on two lines before it is clamped.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchUnifiedLogs = vi.hoisted(() => vi.fn());
vi.mock('@/soc/UnifiedLogs.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/UnifiedLogs.api')>();
  return { ...actual, fetchUnifiedLogs };
});
const navigate = vi.hoisted(() => vi.fn());
vi.mock('@/soc/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/router')>();
  return { ...actual, useNavigateOptional: () => navigate };
});

import { pageHash, RouterProvider } from '../../router';
import UnifiedLogsPage, { entityChipLabel, logsLinkOpts, parseLogsDeepLink } from '../UnifiedLogs';

const NOW = Date.UTC(2026, 11, 8, 12, 0);
const C2 = '198.51.100.77';
const RESPONSE = {
  count: 1,
  partial: false,
  limit: 150,
  truncated: false,
  filters: { rule: null, severity: null, severity_gte: null, entity: C2, entity_kind: 'ip' },
  matched: { count: 12, relation: 'eq' },
  sources: [{ source_id: 'demo-elastic', source_name: 'Elasticsearch (ECS logs)', ok: true, count: 1, mode: 'search', exact: true, total: 12, total_relation: 'eq' }],
  logs: [
    {
      id: 'demo-es-0007',
      ts: '2026-12-07T19:19:26Z',
      source_id: 'demo-elastic',
      source_name: 'Elasticsearch (ECS logs)',
      source_ip: '10.20.1.23',
      user: 'svc_bureau',
      host: 'appsrv02',
      rule: 'C2 beacon (regular interval)',
      severity: 70,
      message: `Beacon 6 from appsrv02 to ${C2}:443 (updates-win-sync.example), a long message the analyst reads`,
      _raw: {},
    },
  ],
};

function show(hash: string) {
  window.location.hash = hash;
  return render(
    <RouterProvider>
      <UnifiedLogsPage />
    </RouterProvider>,
  );
}

beforeEach(() => {
  fetchUnifiedLogs.mockReset();
  fetchUnifiedLogs.mockResolvedValue(RESPONSE);
  navigate.mockClear();
});
afterEach(() => {
  window.location.hash = '';
  navigate.mockReset();
});

describe('the entity deep link', () => {
  it('reads the entity filter and writes it back', () => {
    const link = parseLogsDeepLink({ logEntity: C2, logEntityKind: 'ip', from: 'now-7d', to: 'now' }, NOW);
    expect(link?.entity).toEqual({ value: C2, kind: 'ip' });
    expect(logsLinkOpts(link!)).toEqual({ logEntity: C2, logEntityKind: 'ip', from: 'now-7d', to: 'now' });
    const role = parseLogsDeepLink({ logEntity: 'pnair', logEntityKind: 'user', logEntityRole: 'destination' }, NOW);
    expect(role?.entity).toEqual({ value: 'pnair', kind: 'user', role: 'destination' });
    expect(entityChipLabel(role!.entity!)).toBe('User is pnair, as destination');
    // "any" is the default role: it is not kept.
    expect(parseLogsDeepLink({ logEntity: C2, logEntityKind: 'ip', logEntityRole: 'any' }, NOW)?.entity).toEqual({
      value: C2,
      kind: 'ip',
    });
  });

  it('ignores the whole link when the entity is half there or malformed', () => {
    expect(parseLogsDeepLink({ logEntity: C2 }, NOW)).toBeNull();
    expect(parseLogsDeepLink({ logEntityKind: 'ip', from: 'now-1d' }, NOW)).toBeNull();
    expect(parseLogsDeepLink({ logEntity: C2, logEntityKind: 'mac' }, NOW)).toBeNull();
    expect(parseLogsDeepLink({ logEntity: 'a‮b', logEntityKind: 'user' }, NOW)).toBeNull();
    expect(parseLogsDeepLink({ logEntity: '   ', logEntityKind: 'user' }, NOW)).toBeNull();
  });

  it('keeps the entity keys in the hash, and only valid ones', () => {
    expect(pageHash('logs', { logEntity: C2, logEntityKind: 'ip', logEntityRole: 'source' })).toBe(
      `#/logs?logEntity=${C2}&logEntityKind=ip&logEntityRole=source`,
    );
    expect(pageHash('logs', { logEntity: C2, logEntityKind: 'a b' })).toBe(`#/logs?logEntity=${C2}`);
  });

  it('opens Logs on the same population, with a removable chip', async () => {
    const user = userEvent.setup();
    show(pageHash('logs', { logEntity: C2, logEntityKind: 'ip', from: 'now-7d', to: 'now', sourceId: 'demo-elastic' }));
    await waitFor(() =>
      expect(fetchUnifiedLogs).toHaveBeenLastCalledWith({
        limit: 150,
        query: undefined,
        from: 'now-7d',
        to: 'now',
        source_id: 'demo-elastic',
        entity: C2,
        entity_kind: 'ip',
      }),
    );
    const chip = await screen.findByRole('button', { name: `Remove filter: IP is ${C2}, any role` });
    expect(await screen.findByTestId('logs-matched')).toHaveTextContent('12 events');
    await user.click(chip);
    expect(navigate).toHaveBeenLastCalledWith('logs', { from: 'now-7d', to: 'now', sourceId: 'demo-elastic' });
    await waitFor(() => expect(fetchUnifiedLogs.mock.calls.at(-1)?.[0]).not.toHaveProperty('entity'));
  });

  it('sends a role only when one was asked', async () => {
    show(pageHash('logs', { logEntity: 'pnair', logEntityKind: 'user', logEntityRole: 'destination' }));
    await waitFor(() =>
      expect(fetchUnifiedLogs.mock.calls.at(-1)?.[0]).toMatchObject({
        entity: 'pnair',
        entity_kind: 'user',
        entity_role: 'destination',
      }),
    );
  });
});

describe('the Message column', () => {
  it('reads on two lines and Source takes 10rem', async () => {
    show(pageHash('logs', { logEntity: C2, logEntityKind: 'ip', from: 'now-7d' }));
    const message = await screen.findByTestId('ulog-message');
    expect(message.className).toContain('line-clamp-2');
    expect(message.className).not.toContain('truncate');
    expect(screen.getByRole('columnheader', { name: 'Source' }).className).toContain('w-[10rem]');
  });
});
