/**
 * Start runbook (Round 14, SPEC §4.10.11): the best match is pre-selected with its
 * explanation, then Other matches, Fallback and All published runbooks; a preview of the
 * selected runbook's phases; "Suggest a runbook" adds an entry a person must select; the
 * note goes with the attach. A runbook never closes a case. Also its states (loading,
 * nothing to start, a failed read), the keyboard (one radio group, arrow keys) and the
 * phone structure (the selected entry carries its phases when there is no preview).
 *
 * Round 21 (RBT): runbooks in trial with no published version are listed outside the radio
 * group under "In trial (not published yet)" with why they cannot start and "Open the
 * trial"; a published runbook whose next version is in trial says so; nothing is
 * pre-selected once a runbook is on the case; the first load is the shared loading state.
 */
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';

expect.extend(toHaveNoViolations);

const api = vi.hoisted(() => ({
  getRunbookCandidates: vi.fn(),
  getRunbookDetail: vi.fn(),
  attachRunbook: vi.fn(),
  suggestRunbook: vi.fn(),
}));

vi.mock('@/lib/api-runbooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-runbooks')>();
  return { ...actual, ...api };
});

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@/soc/router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/router')>()),
  useNavigateOptional: () => navigate,
}));

import type { RunbookCandidate } from '@/lib/types-runbooks';
import { StartRunbookDialog } from '../StartRunbookDialog';
import { DEFINITION, makeRun } from './fixtures';

function candidate(partial: Partial<RunbookCandidate> & Pick<RunbookCandidate, 'id' | 'title' | 'group'>): RunbookCandidate {
  return {
    summary: '',
    version: 1,
    origin: 'builtin',
    phases: ['triage', 'investigate'],
    explanation: null,
    reason: null,
    ...partial,
  };
}

const CANDIDATES: RunbookCandidate[] = [
  candidate({
    id: 'brute-force',
    title: 'Brute force and password spray',
    group: 'best',
    version: 4,
    explanation: { tier: 3, matched: [{ criterion: 'rule_ids', value: ['auth-failures'] }], missed: [], tie: false },
  }),
  candidate({ id: 'account-takeover', title: 'Account takeover', group: 'other' }),
  candidate({ id: 'generic', title: 'Generic incident', group: 'fallback' }),
  candidate({ id: 'phishing', title: 'Phishing', group: 'all' }),
];

const IN_TRIAL = candidate({
  id: 'night-checks',
  title: 'Night shift checks',
  group: 'in_trial',
  origin: 'operator',
  startable: false,
  unavailable_reason: 'Version 1 is in trial. It can be started on a case once it is published.',
  trial: { version: 1 },
});

beforeEach(() => {
  navigate.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  api.getRunbookCandidates.mockResolvedValue({ candidates: CANDIDATES });
  api.getRunbookDetail.mockResolvedValue({ live: { definition: DEFINITION } });
  api.suggestRunbook.mockResolvedValue({ candidate: null, estimate: null });
});

function renderDialog(over: Partial<React.ComponentProps<typeof StartRunbookDialog>> = {}) {
  const onStarted = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <StartRunbookDialog
      open
      onOpenChange={onOpenChange}
      caseId="case-1"
      caseLine="CASE-000214 · Password spray"
      aiSuggest
      attachedIds={[]}
      onStarted={onStarted}
      {...over}
    />,
  );
  return { onStarted, onOpenChange };
}

describe('StartRunbookDialog', () => {
  it('groups the runbooks and pre-selects the best match with its preview', async () => {
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    for (const group of ['Best match', 'Other matches', 'Fallback', 'All published runbooks']) {
      expect(await within(dialog).findByText(group)).toBeInTheDocument();
    }
    const best = within(dialog).getByRole('radio', { name: /Brute force and password spray, Best match/ });
    expect(best).toBeChecked();
    // The preview lists the selected runbook's phases with their step counts.
    const phases = await within(dialog).findByRole('list', { name: 'Phases' });
    expect(phases).toHaveTextContent('Triage');
    expect(phases).toHaveTextContent('Contain');
    expect(dialog).toHaveTextContent('A runbook never closes a case.');
    expect(dialog.textContent).not.toMatch(/—|playbook/i);
  });

  it('says which selection method chose the best match (Round 21, R21-RBS 8.6)', async () => {
    const selection = {
      method: 'scored',
      posture: 'guides_agent',
      basis: 'after_verdict',
      score: 0.505,
      bar: 0.4,
      exact_matches: 0,
      factors: [],
    };
    api.getRunbookCandidates.mockResolvedValue({
      candidates: CANDIDATES.map((c) => (c.group === 'best' ? { ...c, selection } : c)),
    });
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Best match by Weighted score · score 0.51')).toBeInTheDocument();
    // The groups and the pre-selection are unchanged.
    expect(within(dialog).getByRole('radio', { name: /Brute force and password spray, Best match/ })).toBeChecked();
  });

  it('says a best match is for people only, and keeps the Rules explanation under Rules', async () => {
    const peopleOnly = { method: 'scored', posture: 'people_only', basis: 'after_verdict', score: 0.25, bar: 0.4, exact_matches: 0, factors: [] };
    api.getRunbookCandidates.mockResolvedValue({
      candidates: CANDIDATES.map((c) => (c.group === 'best' ? { ...c, selection: peopleOnly } : c)),
    });
    const { unmount } = render(
      <StartRunbookDialog open onOpenChange={vi.fn()} caseId="case-1" caseLine="CASE-1" aiSuggest attachedIds={[]} onStarted={vi.fn()} />,
    );
    expect(await screen.findByText('Best match by Weighted score · score 0.25, for people only')).toBeInTheDocument();
    unmount();
    api.getRunbookCandidates.mockResolvedValue({
      candidates: CANDIDATES.map((c) => (c.group === 'best' ? { ...c, selection: { ...peopleOnly, method: 'rules', posture: 'guides_agent' } } : c)),
    });
    renderDialog();
    await screen.findByText('Best match');
    expect(screen.queryByText(/^Best match by/)).not.toBeInTheDocument();
  });

  it('starts the selected runbook with the note and hands the run back', async () => {
    const user = userEvent.setup();
    const run = makeRun({ runbook_id: 'account-takeover', title: 'Account takeover', attached_by: 'person', attached_actor: 'ben' });
    api.attachRunbook.mockResolvedValue({ already_attached: false, run, progress: null, revision: 4 });
    const { onStarted, onOpenChange } = renderDialog();
    await user.click(await screen.findByRole('radio', { name: /Account takeover, Other matches/ }));
    await user.type(screen.getByLabelText('Note for the team (optional)'), 'The VPN owner asked for it.');
    await user.click(screen.getByRole('button', { name: 'Start runbook' }));
    expect(api.attachRunbook).toHaveBeenCalledWith('case-1', { runbook_id: 'account-takeover', note: 'The VPN owner asked for it.' });
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(expect.objectContaining({ run })));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('adds the AI suggestion as an entry a person must select', async () => {
    const user = userEvent.setup();
    api.suggestRunbook.mockImplementation((_case: string, opts?: { dryRun?: boolean }) =>
      Promise.resolve(
        opts?.dryRun
          ? { candidate: null, estimate: null }
          : { candidate: candidate({ id: 'phishing', title: 'Phishing', group: 'suggested', reason: 'The sign-ins began after a lure email.' }), estimate: null },
      ),
    );
    renderDialog();
    await screen.findByText('Best match');
    await user.click(screen.getByRole('button', { name: 'Suggest a runbook' }));
    expect(await screen.findByText('Suggested by the AI')).toBeInTheDocument();
    expect(screen.getByText('The AI suggested Phishing. Select it to start it.')).toBeInTheDocument();
    // Never selected for the person, and listed once.
    expect(screen.getByRole('radio', { name: /Brute force and password spray/ })).toBeChecked();
    expect(screen.getAllByRole('radio', { name: /^Phishing/ })).toHaveLength(1);
  });

  it('shows the refusal when the start fails and keeps the dialog open', async () => {
    const user = userEvent.setup();
    const { ApiError } = await import('@/lib/api');
    api.attachRunbook.mockRejectedValue(
      new ApiError(409, 'Runbooks are turned off.', { detail: { code: 'runbook_state', message: 'Runbooks are turned off.' } }),
    );
    const { onOpenChange } = renderDialog();
    await screen.findByText('Best match');
    await user.click(screen.getByRole('button', { name: 'Start runbook' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Runbooks are turned off.');
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('says it is loading until the runbooks are listed', async () => {
    let answer: (value: { candidates: RunbookCandidate[] }) => void = () => undefined;
    api.getRunbookCandidates.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderDialog();
    const dialog = await screen.findByRole('dialog');
    // Round 21 (RBT-D13): the shared loading state, one status region named for its wait.
    // Since UIL the status element holds the ring and its words, and the loading box around
    // it carries aria-busy.
    const status = within(dialog).getByRole('status', { name: 'Loading runbooks' });
    expect(status.closest('[data-loading-layout]')).toHaveAttribute('aria-busy', 'true');
    // Nothing is selected yet, so Start runbook says it cannot start.
    expect(within(dialog).getByRole('button', { name: 'Start runbook' })).toHaveAttribute('aria-disabled', 'true');
    await act(async () => answer({ candidates: CANDIDATES }));
    expect(within(dialog).queryByRole('status', { name: 'Loading runbooks' })).toBeNull();
    expect(within(dialog).queryByText('Loading runbooks')).toBeNull();
  });

  it('says so when no published runbook can start on the case', async () => {
    api.getRunbookCandidates.mockResolvedValue({ candidates: [] });
    renderDialog();
    expect(await screen.findByText('No published runbook can be started on this case.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start runbook' })).toHaveAttribute('aria-disabled', 'true');
  });

  it("shows the server's sentence when the runbooks cannot be listed", async () => {
    const { ApiError } = await import('@/lib/api');
    api.getRunbookCandidates.mockRejectedValue(
      new ApiError(503, 'The runbook library is unavailable.', {
        detail: { code: 'runbook_unavailable', message: 'The runbook library is unavailable.' },
      }),
    );
    renderDialog();
    expect(await screen.findByRole('alert')).toHaveTextContent('The runbook library is unavailable.');
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('moves the choice with the arrow keys inside one radio group', async () => {
    const user = userEvent.setup();
    renderDialog();
    const best = await screen.findByRole('radio', { name: /Brute force and password spray, Best match/ });
    expect(best).toBeChecked();
    act(() => best.focus());
    // Held down as a person presses it (Radix moves focus a tick after keydown and checks
    // the radio it lands on while the arrow key is still down).
    await user.keyboard('{ArrowDown>}');
    const next = screen.getByRole('radio', { name: /Account takeover, Other matches/ });
    await waitFor(() => expect(next).toBeChecked());
    await user.keyboard('{/ArrowDown}');
    expect(document.activeElement).toBe(next);
    // One tab stop for the whole list (roving focus).
    const stops = screen.getAllByRole('radio').filter((r) => r.getAttribute('tabindex') !== '-1');
    expect(stops).toHaveLength(1);
  });

  it('lists the selected runbook phases under its own entry for a narrow dialog with no preview', async () => {
    renderDialog();
    await screen.findByText('Best match');
    // jsdom has no container queries: both are in the DOM, the entry line hidden by CSS from 44rem.
    const line = document.querySelector('[data-start-phases]');
    expect(line).toHaveTextContent('Triage, Investigate');
    expect(line?.className).toContain('@[44rem]/pick:hidden');
    // Only the selected entry carries it.
    expect(document.querySelectorAll('[data-start-phases]')).toHaveLength(1);
    // The dialog takes the full height on a phone and the footer reads before its buttons there.
    const dialog = screen.getByTestId('start-runbook-dialog');
    expect(dialog.className).toContain('max-h-[calc(100dvh-2rem)]');
    expect(dialog.textContent).not.toMatch(/—|playbook/i);
  });
  // ------------------------------------------------------------------------- //
  // Round 21 (RBT)
  // ------------------------------------------------------------------------- //
  it('renders the In trial group outside the radio group with its reason and link', async () => {
    api.getRunbookCandidates.mockResolvedValue({ candidates: [...CANDIDATES, IN_TRIAL] });
    renderDialog();
    const group = await screen.findByRole('group', { name: 'In trial (not published yet)' });
    expect(within(group).getByText('Night shift checks')).toBeInTheDocument();
    expect(within(group).getByText('Version 1 is in trial. It can be started on a case once it is published.')).toBeInTheDocument();
    const link = within(group).getByRole('link', { name: 'Open the trial of Night shift checks' });
    expect(link.getAttribute('href')).toContain('runbooks');
    expect(link.getAttribute('href')).toContain('night-checks');
    // Never a choice: no radio for it, and the radio group does not hold it.
    expect(screen.queryByRole('radio', { name: /Night shift checks/ })).toBeNull();
    expect(within(screen.getByRole('radiogroup')).queryByText('Night shift checks')).toBeNull();
    expect(screen.getAllByRole('radio')).toHaveLength(CANDIDATES.length);
    // The best match is still the choice.
    expect(screen.getByRole('radio', { name: /Brute force and password spray, Best match/ })).toBeChecked();
  });

  it('keeps the arrow keys among the runbooks that can start', async () => {
    const user = userEvent.setup();
    api.getRunbookCandidates.mockResolvedValue({ candidates: [...CANDIDATES, IN_TRIAL] });
    renderDialog();
    const best = await screen.findByRole('radio', { name: /Brute force and password spray, Best match/ });
    act(() => best.focus());
    await user.keyboard('{ArrowUp>}');
    // Up from the first entry wraps to the last runbook that can start, never the trial.
    await waitFor(() => expect(screen.getByRole('radio', { name: /Phishing, All published runbooks/ })).toBeChecked());
    await user.keyboard('{/ArrowUp}');
    // Tab leaves the radio group for the link, then the Suggest button.
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Open the trial of Night shift checks' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Suggest a runbook' }));
  });

  it('leaves Start runbook unavailable when nothing can be started', async () => {
    api.getRunbookCandidates.mockResolvedValue({ candidates: [IN_TRIAL] });
    renderDialog();
    const line = await screen.findByText('No published runbook can be started on this case.');
    const group = screen.getByRole('group', { name: 'In trial (not published yet)' });
    expect(line.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start runbook' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Pick a runbook to see its phases.')).toBeInTheDocument();
  });

  it('marks a runbook whose next version is in trial and names both versions in the footer', async () => {
    api.getRunbookCandidates.mockResolvedValue({
      candidates: CANDIDATES.map((c) => (c.id === 'brute-force' ? { ...c, trial: { version: 5 } } : c)),
    });
    renderDialog();
    const radio = await screen.findByRole('radio', {
      name: 'Brute force and password spray, Best match, version 5 is in trial',
    });
    expect(radio).toBeChecked();
    expect(screen.getByText(/v5 in trial/)).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(
      'Attaches published version 4 to this case. Its lookups run now and attach their results as evidence. Version 5 is in trial; once it is published, you can switch this run to it. A runbook never closes a case.',
    );
    expect(dialog.textContent).not.toMatch(/[\u2013\u2014]|playbook/i);
  });

  it('shows the no-match line above the In trial group when a search finds only runbooks in trial', async () => {
    const user = userEvent.setup();
    api.getRunbookCandidates.mockImplementation((_case: string, q?: string) =>
      Promise.resolve({ candidates: q ? [IN_TRIAL] : [...CANDIDATES, IN_TRIAL] }),
    );
    renderDialog();
    await screen.findByText('Best match');
    await user.type(screen.getByLabelText('Search runbooks'), 'night');
    const line = await screen.findByText('No published runbook matches that search.');
    const group = screen.getByRole('group', { name: 'In trial (not published yet)' });
    expect(line.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start runbook' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('selects nothing once a runbook is on the case', async () => {
    renderDialog({ attachedIds: ['generic'] });
    await screen.findByText('Best match');
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(screen.getByText('Pick a runbook to see its phases.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start runbook' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('never selects the fallback beside an AI suggestion', async () => {
    api.getRunbookCandidates.mockResolvedValue({
      candidates: [
        candidate({ id: 'phishing', title: 'Phishing', group: 'suggested', reason: 'A lure email came first.' }),
        candidate({ id: 'generic', title: 'Generic incident', group: 'fallback' }),
      ],
    });
    renderDialog();
    await screen.findByText('Suggested by the AI');
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
  });

  it('clears the pre-selected fallback when the AI suggests a runbook', async () => {
    const user = userEvent.setup();
    api.getRunbookCandidates.mockResolvedValue({
      candidates: [
        candidate({ id: 'generic', title: 'Generic incident', group: 'fallback' }),
        candidate({ id: 'phishing', title: 'Phishing', group: 'all' }),
      ],
    });
    api.suggestRunbook.mockImplementation((_case: string, opts?: { dryRun?: boolean }) =>
      Promise.resolve(
        opts?.dryRun
          ? { candidate: null, estimate: null }
          : { candidate: candidate({ id: 'phishing', title: 'Phishing', group: 'suggested', reason: 'A lure email came first.' }), estimate: null },
      ),
    );
    renderDialog();
    expect(await screen.findByRole('radio', { name: 'Generic incident, Fallback' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Suggest a runbook' }));
    expect(await screen.findByText('The AI suggested Phishing. Select it to start it.')).toBeInTheDocument();
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Start runbook' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Pick a runbook to see its phases.')).toBeInTheDocument();
  });

  it('keeps a fallback the person chose when the AI suggests a runbook', async () => {
    const user = userEvent.setup();
    api.getRunbookCandidates.mockResolvedValue({
      candidates: [
        candidate({ id: 'generic', title: 'Generic incident', group: 'fallback' }),
        candidate({ id: 'phishing', title: 'Phishing', group: 'all' }),
        candidate({ id: 'account-takeover', title: 'Account takeover', group: 'all' }),
      ],
    });
    api.suggestRunbook.mockImplementation((_case: string, opts?: { dryRun?: boolean }) =>
      Promise.resolve(
        opts?.dryRun
          ? { candidate: null, estimate: null }
          : { candidate: candidate({ id: 'phishing', title: 'Phishing', group: 'suggested', reason: 'A lure email came first.' }), estimate: null },
      ),
    );
    renderDialog();
    await user.click(await screen.findByRole('radio', { name: 'Account takeover, All published runbooks' }));
    await user.click(screen.getByRole('radio', { name: 'Generic incident, Fallback' }));
    await user.click(screen.getByRole('button', { name: 'Suggest a runbook' }));
    expect(await screen.findByText('The AI suggested Phishing. Select it to start it.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Generic incident, Fallback' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Start runbook' })).not.toHaveAttribute('aria-disabled');
  });

  it('has no axe violations with the In trial group', async () => {
    api.getRunbookCandidates.mockResolvedValue({
      candidates: [...CANDIDATES.map((c) => (c.id === 'phishing' ? { ...c, version: 2, trial: { version: 3 } } : c)), IN_TRIAL],
    });
    renderDialog();
    await screen.findByRole('group', { name: 'In trial (not published yet)' });
    // The best match is selected as the list arrives, its phases come from their own read, and the
    // radio group takes its tab stop once it has counted its items, a render after them. Wait for
    // both inside the async wrapper, so neither render lands outside act while axe runs (the
    // dialog's focus scope and layers then warned), and axe reads the settled dialog (I25 sweep).
    await screen.findByRole('list', { name: 'Phases' });
    await waitFor(() => expect(screen.getByRole('radiogroup')).toHaveAttribute('tabindex', '0'));
    expect(await axe(screen.getByRole('dialog'))).toHaveNoViolations();
  });

  it("renders an older server's answer exactly as before", async () => {
    renderDialog();
    await screen.findByText('Best match');
    expect(screen.queryByRole('group', { name: 'In trial (not published yet)' })).toBeNull();
    expect(screen.queryByText(/in trial/)).toBeNull();
    expect(screen.getAllByRole('radio')).toHaveLength(CANDIDATES.length);
    expect(screen.getByRole('radio', { name: 'Brute force and password spray, Best match' })).toBeChecked();
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Attaches the published version to this case. Its lookups run now and attach their results as evidence. A runbook never closes a case.',
    );
  });

  it('keeps the mark when the AI suggests a runbook whose next version is in trial', async () => {
    const user = userEvent.setup();
    api.getRunbookCandidates.mockResolvedValue({
      candidates: CANDIDATES.map((c) => (c.id === 'phishing' ? { ...c, version: 2, trial: { version: 3 } } : c)),
    });
    api.suggestRunbook.mockImplementation((_case: string, opts?: { dryRun?: boolean }) =>
      Promise.resolve(
        opts?.dryRun
          ? { candidate: null, estimate: null }
          : { candidate: candidate({ id: 'phishing', title: 'Phishing', group: 'all', version: 2, reason: 'A lure email.' }), estimate: null },
      ),
    );
    renderDialog();
    await screen.findByText('Best match');
    await user.click(screen.getByRole('button', { name: 'Suggest a runbook' }));
    expect(
      await screen.findByRole('radio', { name: 'Phishing, Suggested by the AI, version 3 is in trial' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('radio', { name: /^Phishing/ })).toHaveLength(1);
  });

  it('does not refetch when the parent re-renders with the same runs', async () => {
    const props = {
      open: true,
      onOpenChange: vi.fn(),
      caseId: 'case-1',
      caseLine: 'CASE-000214 · Password spray',
      aiSuggest: false,
      onStarted: vi.fn(),
    };
    const { rerender } = render(<StartRunbookDialog {...props} attachedIds={[]} />);
    await screen.findByText('Best match');
    rerender(<StartRunbookDialog {...props} attachedIds={[]} />);
    rerender(<StartRunbookDialog {...props} attachedIds={[]} />);
    // Wait past the fetch's zero-delay timer, so a refetch would have been made by now.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(api.getRunbookCandidates).toHaveBeenCalledTimes(1);
  });

  it("follows Open the trial to the runbook's Trial view, closes the dialog and leaves focus off the opener", async () => {
    const user = userEvent.setup();
    api.getRunbookCandidates.mockResolvedValue({ candidates: [...CANDIDATES, IN_TRIAL] });
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open the picker
          </button>
          <main id="socMain" tabIndex={-1}>
            Case page
          </main>
          <StartRunbookDialog
            open={open}
            onOpenChange={setOpen}
            caseId="case-1"
            caseLine="CASE-000214 · Password spray"
            aiSuggest={false}
            attachedIds={[]}
            onStarted={vi.fn()}
          />
        </>
      );
    }
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open the picker' });
    await user.click(opener);
    const link = await screen.findByRole('link', { name: 'Open the trial of Night shift checks' });
    // Focus must never go back to the opener on the way: in the app the close animation can
    // outlast the frame that focuses the page, and the opener would then keep focus.
    const openerFocus = vi.fn();
    opener.addEventListener('focus', openerFocus);
    await user.click(link);
    expect(navigate).toHaveBeenCalledWith('runbooks', { id: 'night-checks', runbookView: 'trial' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const main = document.getElementById('socMain');
    await waitFor(() => expect(document.activeElement).toBe(main));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(openerFocus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(main);
  });
});
