/**
 * The lead card (HUNT SPEC 6.3): the entity as plain text, the methods, New today or Seen
 * before, the score and its Explain, the events read on request with the lead KEY (never the
 * id) and without `sources:read` the counts only, aged-out rows, the AI note and the reasons
 * a lead was not triaged, and the actions with their grants, dialogs and Demo refusal.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { api, grants, authState, toastMock, users } = vi.hoisted(() => ({
  api: {
    getHuntReportRows: vi.fn(),
    gradeHuntLead: vi.fn(),
    promoteHuntLead: vi.fn(),
    investigateHuntLead: vi.fn(),
    addHuntSuppression: vi.fn(),
  },
  grants: { current: null as Set<string> | null },
  authState: { current: {} as { authEnabled?: boolean; rbacEnabled?: boolean; role?: string } },
  toastMock: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  users: vi.fn(),
}));

vi.mock('@/lib/api-hunts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-hunts')>();
  return { ...actual, ...api };
});
vi.mock('@/soc/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/auth')>();
  const hasPermission = (resource: string, action: string) => grants.current === null || grants.current.has(`${resource}:${action}`);
  return {
    ...actual,
    useAuth: () => ({ hasPermission, ...authState.current }),
    useOptionalAuth: () => ({ hasPermission, username: 'alice', ...authState.current }),
  };
});
vi.mock('@/soc/pages/CaseDetail.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/soc/pages/CaseDetail.api')>();
  return { ...actual, listPickableUsers: users };
});
vi.mock('sonner', () => ({ toast: toastMock }));

import type { HuntLead } from '@/lib/types-hunts';
import { TooltipProvider } from '@/ui/tooltip';

import { LeadCard, leadLogsOpts, showLabel, type LeadContext } from '../LeadCard';
import { reasonProblem } from '../LeadActions';
import { leadStateText, seenText } from '../text';
import { lead, refused, reportSample, rowsSample } from './fixtures';

/**
 * Open the lead's More actions menu (Round 21 UIG2-D14: Investigate and Mark benign sit in it)
 * and return the item named `name`, or null.
 */
async function moreItem(card: HTMLElement, name: string): Promise<HTMLElement | null> {
  const trigger = within(card).queryByRole('button', { name: /^More actions for the lead on / });
  if (!trigger) return null;
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  const menu = await screen.findByRole('menu');
  return within(menu).queryByRole('menuitem', { name });
}


function ctx(change: Partial<LeadContext> = {}): LeadContext {
  const r = reportSample();
  return {
    runId: r.run_id,
    window: r.window,
    names: { 'demo-elastic': 'Elasticsearch (ECS logs)' },
    canReadSources: true,
    demo: false,
    phone: false,
    ...change,
  };
}

function renderCard(l: HuntLead, c: Partial<LeadContext> = {}, onChanged = vi.fn()) {
  render(
    <TooltipProvider>
      <LeadCard lead={l} ctx={ctx(c)} onChanged={onChanged} />
    </TooltipProvider>,
  );
  return { card: screen.getByTestId('lead-card'), onChanged };
}

beforeEach(() => {
  grants.current = null;
  authState.current = {};
  for (const fn of Object.values(api)) fn.mockReset();
  for (const fn of Object.values(toastMock)) fn.mockReset();
  users.mockReset().mockResolvedValue([{ username: 'bob', display_name: 'Bob Lee', active: true }]);
});

describe('what the card says', () => {
  it('shows the entity as text, its methods, its history and its score', () => {
    const { card } = renderCard(lead({ entity: { kind: 'user', value: '<b>njoshi</b>', field: 'user.name' } }));
    expect(within(card).getByText('<b>njoshi</b>')).toBeInTheDocument();
    expect(card.querySelector('b')).toBeNull();
    expect(card).toHaveTextContent('Random review');
    expect(card).toHaveTextContent('Seen in 1 earlier report since 11 Dec 2026');
    expect(within(card).getByTestId('lead-score')).toHaveTextContent('45');
    expect(card).toHaveTextContent('Review sample');
  });

  it('the state reads as a grade, a case, or a suppression with its end date', () => {
    const day = (v: string) => `<${v}>`;
    expect(leadStateText({ state: 'open' }, day)).toBe('Open');
    expect(leadStateText({ state: 'graded', grade: 'not_enough_information' }, day)).toBe('Not enough information');
    expect(leadStateText({ state: 'promoted', case_number: 'SOC-1042' }, day)).toBe('Promoted to case SOC-1042');
    expect(leadStateText({ state: 'suppressed', suppressed_until: '2027-01-12T00:00:00Z' }, day)).toBe('Suppressed until <2027-01-12T00:00:00Z>');
    expect(leadStateText({ state: 'suppressed', suppressed_until: null }, day)).toBe('Suppressed');
    expect(seenText({ new: true })).toBe('New today');
  });

  it('Open in Logs takes the entity over the report window', () => {
    const r = reportSample();
    expect(leadLogsOpts(lead(), r.window)).toEqual({ logEntity: 'njoshi', logEntityKind: 'user', from: r.window.from, to: r.window.to });
    expect(leadLogsOpts({ entity: { kind: 'network', value: '10.0.0.0/24', field: 'source.ip' } }, r.window)?.logEntityKind).toBe('ip');
    expect(leadLogsOpts({ entity: { kind: 'value', value: 'x', field: 'process.name' } }, r.window)).toBeNull();
  });

  it('a first-seen pair opens Logs on both halves, not on every event of the entity (X3X-4)', () => {
    const r = reportSample();
    const pair = { entity: { kind: 'user', value: 'sgupta', field: 'user.name' }, pair: { kind: 'network', value: '10.20.1.0/24', field: 'source.ip' } };
    expect(leadLogsOpts(pair, r.window)).toEqual({ q: '@user:"sgupta" AND @ip:"10.20.1.0/24"', from: r.window.from, to: r.window.to });
    const host = { entity: { kind: 'user', value: 'r.alvarez', field: 'user.name' }, pair: { kind: 'host', value: 'srv-dc03', field: 'host.name' } };
    expect(leadLogsOpts(host, r.window)?.q).toBe('@user:"r.alvarez" AND @host:"srv-dc03"');
  });

  it('an aggregate lead of one event says Open in Logs shows it', () => {
    const { card } = renderCard(lead({ event_refs: [], event_total: 1, event_total_basis: 'exact' }));
    expect(within(card).getByTestId('lead-events-counted')).toHaveTextContent('1 event counted by the review; Open in Logs shows it.');
  });
});

describe('the events', () => {
  it('reads them on request with the lead key and shows them in the event table', async () => {
    api.getHuntReportRows.mockResolvedValue(rowsSample());
    const l = lead();
    const { card } = renderCard(l);
    fireEvent.click(within(card).getByRole('button', { name: 'Show the event' }));
    await within(card).findByTestId('lead-events');
    expect(api.getHuntReportRows).toHaveBeenCalledWith(reportSample().run_id, { leadKey: l.lead_key, limit: 5 });
    expect(api.getHuntReportRows.mock.calls[0][1].leadKey).not.toContain('.');
  });

  it('focus moves to the events read, never to the page body (X3X-6)', async () => {
    api.getHuntReportRows.mockResolvedValue(rowsSample());
    const { card } = renderCard(lead());
    const show = within(card).getByRole('button', { name: 'Show the event' });
    show.focus();
    fireEvent.click(show);
    const events = await within(card).findByTestId('lead-events');
    await waitFor(() => expect(events.contains(document.activeElement)).toBe(true));
    expect(document.activeElement).not.toBe(document.body);
  });

  it('says how many it kept when the lead counted more', () => {
    expect(showLabel(1, 1)).toBe('Show the event');
    expect(showLabel(2, 2)).toBe('Show the 2 events');
    expect(showLabel(3, 181)).toBe('Show 3 of them');
  });

  it('without sources:read: counts only, and why', () => {
    const { card } = renderCard(lead(), { canReadSources: false });
    expect(within(card).getByTestId('lead-events-locked')).toHaveTextContent(
      '1 event, 1 source' + 'You can see counts and entity values. Ask for permission to read sources to see the events.',
    );
    expect(within(card).queryByRole('button', { name: /^Show/ })).toBeNull();
  });

  it('rows a push source no longer holds read as aged out of its newest 500', async () => {
    api.getHuntReportRows.mockResolvedValue({ rows: [{ ref: { source_id: 'push-1', id: 'e1' }, status: 'aged_out', row: null }], total: 1 });
    const { card } = renderCard(lead({ event_refs: [{ source_id: 'push-1', id: 'e1' }] }), { ringSources: new Set(['push-1']), names: { 'push-1': 'Syslog' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Show the event' }));
    expect(await within(card).findByText("These events are no longer in Syslog's newest 500.")).toBeInTheDocument();
  });
});

describe('the AI note', () => {
  it('a written note is plain text, says when it was shortened, and cites events', () => {
    const { card } = renderCard(
      lead({
        ai_note: {
          status: 'written',
          text: 'Assessment: likely benign (confidence 0.7).\n<script>x</script>',
          text_truncated: true,
          event_refs: [{ source_id: 'demo-elastic', id: 'demo-es-0079' }],
          reads: 3,
          cost_usd: null,
        },
      }),
    );
    const note = within(card).getByTestId('lead-ai-note');
    expect(note).toHaveTextContent('AI note');
    expect(note).toHaveTextContent('<script>x</script>');
    expect(note.querySelector('script')).toBeNull();
    expect(note).toHaveTextContent('The full note is in the audit log.');
    expect(within(note).getByRole('button', { name: 'Event 1' })).toBeInTheDocument();
    expect(note).toHaveTextContent('3 reads');
    expect(note).not.toHaveTextContent('$');
  });

  it('a lead that was not triaged says why', () => {
    const { card } = renderCard(lead({ ai_note: { status: 'not_triaged', not_triaged_reason: 'headroom' } }));
    expect(within(card).getByTestId('lead-ai-note')).toHaveTextContent('Not triaged: the AI budget is nearly used');
  });
});

describe('the actions', () => {
  it('Investigate is shown only with cases:reinvestigate, Mark benign only with hunts:manage', () => {
    grants.current = new Set(['hunts:read', 'hunts:run', 'cases:write']);
    const { card } = renderCard(lead({ state: 'open', grade: null }));
    expect(within(card).getByRole('button', { name: 'Promote' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Investigate' })).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Mark benign' })).toBeNull();
    expect(within(card).getByRole('group', { name: 'Grade this lead' })).toBeInTheDocument();
  });

  it('with role-based access off, a tier 1 analyst may grade and promote but not investigate or mark benign (C3R-1)', () => {
    authState.current = { authEnabled: true, rbacEnabled: false, role: 'analyst_tier1' };
    const { card } = renderCard(lead({ state: 'open', grade: null }));
    expect(within(card).getByRole('button', { name: 'Promote' })).toBeInTheDocument();
    expect(within(card).getByRole('group', { name: 'Grade this lead' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Investigate' })).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Mark benign' })).toBeNull();
  });

  it('with role-based access off, a tier 2 analyst may investigate but not mark benign', async () => {
    authState.current = { authEnabled: true, rbacEnabled: false, role: 'analyst_tier2' };
    const { card } = renderCard(lead({ state: 'open', grade: null }));
    expect(await moreItem(card, 'Investigate')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Mark benign' })).toBeNull();
  });

  it('with role-based access off, an auditor gets no action', () => {
    authState.current = { authEnabled: true, rbacEnabled: false, role: 'auditor' };
    const { card } = renderCard(lead({ state: 'open', grade: null }));
    expect(within(card).queryByTestId('lead-actions')).toBeNull();
  });

  it('each dialog gives focus back to the control that opened it (X3X-5, UIG2-D14)', async () => {
    const { card } = renderCard(lead({ state: 'open', grade: null }));
    const promote = within(card).getByRole('button', { name: 'Promote' });
    promote.focus();
    fireEvent.click(promote);
    fireEvent.keyDown(await screen.findByRole('alertdialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(promote));
    // Investigate and Mark benign open from the menu, so focus returns to its trigger.
    const trigger = within(card).getByRole('button', { name: /^More actions for the lead on / });
    for (const name of ['Investigate', 'Mark benign']) {
      trigger.focus();
      fireEvent.click((await moreItem(card, name)) as HTMLElement);
      const dialog = await screen.findByRole('alertdialog');
      fireEvent.keyDown(dialog, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(trigger));
    }
  });

  it('a reader sees no action', () => {
    grants.current = new Set(['hunts:read']);
    const { card } = renderCard(lead());
    expect(within(card).queryByTestId('lead-actions')).toBeNull();
  });

  it('a grade is one request and the card shows it at once', async () => {
    api.gradeHuntLead.mockResolvedValue({ ...lead(), state: 'graded', grade: 'useful' });
    const { card, onChanged } = renderCard(lead({ state: 'open', grade: null }));
    fireEvent.click(within(card).getByRole('button', { name: 'Useful' }));
    await waitFor(() => expect(api.gradeHuntLead).toHaveBeenCalledWith(lead().lead_id, 'useful'));
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ state: 'graded', grade: 'useful' }));
    expect(toastMock.success).toHaveBeenCalledWith('Graded Useful.');
  });

  it('Promote holds the case for me, or for someone else with cases:assign', async () => {
    api.promoteHuntLead.mockResolvedValue({ case_id: 'case-1', case_number: 'SOC-1042', attached: false, policy_matched: true });
    const { card, onChanged } = renderCard(lead({ state: 'open', grade: null }));
    fireEvent.click(within(card).getByRole('button', { name: 'Promote' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Open a case for njoshi?');
    expect(dialog).toHaveTextContent('The case is held for you and is never investigated or closed automatically.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open case' }));
    await waitFor(() => expect(api.promoteHuntLead).toHaveBeenCalledWith(lead().lead_id, null));
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ state: 'promoted', case_id: 'case-1', case_number: 'SOC-1042' }));
    expect(toastMock.success.mock.calls[0][0]).toBe(
      'Case SOC-1042 opened. A declared-benign policy matches these events. The case stays open because you opened it.',
    );
  });

  it('Promote onto a case someone else owns says the lead joined it and who keeps it', async () => {
    api.promoteHuntLead.mockResolvedValue({
      case_id: 'case-1', case_number: 'SOC-1042', attached: true, policy_matched: false,
      assignee: 'alice', assignee_kept: true,
    });
    const { card } = renderCard(lead({ state: 'open', grade: null }));
    fireEvent.click(within(card).getByRole('button', { name: 'Promote' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open case' }));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
    expect(toastMock.success.mock.calls[0][0]).toBe('The lead joined case SOC-1042, which stays with alice.');
  });

  it('Promote says when holding a case for someone else needs a permission', async () => {
    grants.current = new Set(['hunts:read', 'hunts:run', 'cases:write']);
    const { card } = renderCard(lead({ state: 'open', grade: null }));
    fireEvent.click(within(card).getByRole('button', { name: 'Promote' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Holding a case for someone else needs the permission to assign cases.');
    expect(users).not.toHaveBeenCalled();
  });

  it('a refused promotion shows the server sentence in the dialog', async () => {
    api.promoteHuntLead.mockRejectedValue(refused(409, 'hunt_lead_already_promoted', 'This lead is already case SOC-7.'));
    const { card } = renderCard(lead({ state: 'open', grade: null }));
    fireEvent.click(within(card).getByRole('button', { name: 'Promote' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open case' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This lead is already case SOC-7.');
  });

  it('Investigate says the auto-close policy applies', async () => {
    api.investigateHuntLead.mockResolvedValue({ case_id: 'case-2', run_id: 'r1' });
    const { card } = renderCard(lead({ state: 'open', grade: null }));
    fireEvent.click((await moreItem(card, 'Investigate')) as HTMLElement);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Open a case for njoshi and investigate it now?');
    expect(dialog).toHaveTextContent('The auto-close policy applies, as for any investigation a person starts.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Investigate' }));
    await waitFor(() => expect(api.investigateHuntLead).toHaveBeenCalledWith(lead().lead_id));
  });

  it('Mark benign sends one request per method family, with its days and reason', async () => {
    api.addHuntSuppression.mockResolvedValue({ id: 'sup-1', expires_at: '2027-01-14T00:00:00Z' });
    const l = lead({ state: 'open', grade: null, methods: ['first_seen', 'hunt-auth-spray', 'hunt-web-tier-scan'] });
    const { card, onChanged } = renderCard(l, { suppressionDays: 30 });
    fireEvent.click((await moreItem(card, 'Mark benign')) as HTMLElement);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Hide this lead from later reports for 30 days?');
    fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), { target: { value: 'Known admin' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark benign' }));
    await waitFor(() => expect(api.addHuntSuppression).toHaveBeenCalledTimes(2));
    expect(api.addHuntSuppression.mock.calls.map((c) => c[0].method)).toEqual(['first_seen', 'library']);
    expect(api.addHuntSuppression.mock.calls[0][0]).toMatchObject({ lead_id: l.lead_id, days: 30, reason: 'Known admin' });
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ state: 'suppressed', suppressed_until: '2027-01-14T00:00:00Z' }));
  });

  it('a reason refuses "<" and more than 120 characters', () => {
    expect(reasonProblem('ok')).toBeNull();
    expect(reasonProblem('<b>')).toBe('A reason cannot contain "<".');
    expect(reasonProblem('x'.repeat(121))).toBe('At most 120 characters.');
  });

  it('a promoted lead keeps its case: no Promote, Investigate or Mark benign', () => {
    const { card } = renderCard(lead({ state: 'promoted', case_id: 'case-1', case_number: 'SOC-1042' }));
    expect(within(card).getByTestId('lead-state')).toHaveTextContent('Promoted to case SOC-1042');
    expect(within(card).queryByRole('button', { name: 'Promote' })).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Mark benign' })).toBeNull();
  });

  it('in Demo every write is off; the card leaves the reason to the page, the sheet says it', () => {
    const { card } = renderCard(lead({ state: 'open', grade: null }), { demo: true });
    expect(within(card).getByRole('button', { name: 'Promote' })).toBeDisabled();
    expect(within(card).getByRole('button', { name: 'Useful' })).toBeDisabled();
    expect(within(card).queryByTestId('lead-actions-demo')).toBeNull();
  });

  it('in Demo the lead sheet says why the actions are off', () => {
    renderCard(lead({ state: 'open', grade: null }), { demo: true, demoReason: true });
    expect(screen.getByTestId('lead-actions-demo')).toHaveTextContent('Demo mode: these reports cannot be changed.');
  });

  it('on a phone the actions sit in one menu', async () => {
    const { card } = renderCard(lead({ state: 'open', grade: null }), { phone: true });
    expect(within(card).queryByRole('button', { name: 'Promote' })).toBeNull();
    const menu = within(card).getByRole('button', { name: 'Actions for the lead on njoshi' });
    menu.focus();
    fireEvent.keyDown(menu, { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: 'Promote' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Useful/ })).toBeInTheDocument();
  });
});
