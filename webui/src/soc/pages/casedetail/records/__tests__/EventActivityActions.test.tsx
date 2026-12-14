/** Round 19 (EVR, SPEC 5.3, 4.14): the Event activity tools on a case. */
import * as React from 'react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api';
import type { Case } from '@/lib/types';

import {
  EventActivityActions,
  MODULE_NOTE,
  allowlistConfirmText,
  caseRules,
  suppressConfirmText,
} from '../EventActivityActions';

expect.extend(toHaveNoViolations);

const mocks = vi.hoisted(() => ({
  permissions: new Set<string>(),
  navigate: vi.fn(),
  refreshNavCounts: vi.fn(),
}));

vi.mock('@/soc/auth', () => ({
  useAuth: () => ({
    username: 'analyst.one',
    hasPermission: (resource: string, action: string) => mocks.permissions.has(`${resource}:${action}`),
  }),
}));
vi.mock('@/soc/router', () => ({ useNavigateOptional: () => mocks.navigate }));
vi.mock('@/soc/nav-counts/count', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/soc/nav-counts/count')>()),
  requestNavCountsRefresh: mocks.refreshNavCounts,
}));

const CASE: Case = {
  case_id: 'evt-1',
  status: 'new',
  origin_role: 'event',
  rule_ids: ['web-scan'],
  assignee: '',
} as Case;

beforeEach(() => {
  mocks.permissions = new Set(['cases:write', 'settings:manage']);
  mocks.navigate.mockReset();
  mocks.refreshNavCounts.mockReset();
});

describe('EventActivityActions', () => {
  it('drafts a suppression proposal after a confirm and links to Approvals', async () => {
    const draft = vi.fn(async () => ({ ok: true, proposal: { id: 'prop-1' } as never }));
    render(<EventActivityActions caseRecord={CASE} draftSuppression={draft} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Suppress similar' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(suppressConfirmText(1));
    await user.click(within(dialog).getByRole('button', { name: 'Draft proposal' }));
    expect(draft).toHaveBeenCalledWith('evt-1');
    expect(await screen.findByTestId('event-activity-outcome')).toHaveTextContent(
      'Suppression proposal drafted. Review it in Approvals.',
    );
    // The navigation's Approvals count takes the new proposal at once (CON-9).
    expect(mocks.refreshNavCounts).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Open Approvals' }));
    expect(mocks.navigate).toHaveBeenCalledWith('approvals');
  });

  it('shows the server refusal as text', async () => {
    const draft = vi.fn(async () => {
      throw new ApiError(422, 'No safe field and value covers most of these events.', {
        detail: { code: 'suppression_not_derivable', message: 'No safe field and value covers most of these events.' },
      });
    });
    render(<EventActivityActions caseRecord={CASE} draftSuppression={draft} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Suppress similar' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Draft proposal' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No safe field and value covers most of these events.');
    expect(mocks.refreshNavCounts).not.toHaveBeenCalled();
  });

  it('puts the rule on the allowlist after a confirm', async () => {
    const allow = vi.fn(async () => ({ ok: true, rule: 'web-scan', added: true, auto_forward_allowlist: ['web-scan'] }));
    render(<EventActivityActions caseRecord={CASE} allowlistRule={allow} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: "Send this rule's event clusters to an investigation" }));
    const dialog = await screen.findByRole('alertdialog');
    // The integration review (BE-SEAM-1): the confirm names the value and its reach.
    expect(dialog).toHaveTextContent(allowlistConfirmText('web-scan'));
    expect(dialog).toHaveTextContent('Every event cluster whose rule value is "web-scan", from every source,');
    await user.click(within(dialog).getByRole('button', { name: 'Add to the allowlist' }));
    expect(allow).toHaveBeenCalledWith('evt-1');
    expect(await screen.findByTestId('event-activity-outcome')).toHaveTextContent(
      'This rule is on the auto-forward allowlist now.',
    );
  });

  it('shows the module refusal and quotes a long value cut short', async () => {
    const message =
      'These events carry no detection rule: their rule value is the module that logged them, so allowlisting it here would send every event cluster of that module, from every source, to an investigation. Add it in Settings if that is what you want.';
    const allow = vi.fn(async () => {
      throw new ApiError(409, message, { detail: { code: 'rule_is_module', message } });
    });
    render(<EventActivityActions caseRecord={{ ...CASE, rule_ids: ['endpoint'] }} allowlistRule={allow} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: "Send this rule's event clusters to an investigation" }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('A value from the default rule field (event.module) names the module');
    await user.click(within(dialog).getByRole('button', { name: 'Add to the allowlist' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(allowlistConfirmText('x'.repeat(200))).toContain(`"${'x'.repeat(120)}…"`);
  });

  it('says when the rule was already there', async () => {
    const allow = vi.fn(async () => ({ ok: true, rule: 'web-scan', added: false, auto_forward_allowlist: ['web-scan'] }));
    render(<EventActivityActions caseRecord={CASE} allowlistRule={allow} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: "Send this rule's event clusters to an investigation" }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Add to the allowlist' }));
    expect(await screen.findByTestId('event-activity-outcome')).toHaveTextContent(
      'This rule was already on the auto-forward allowlist.',
    );
  });

  it('offers the allowlist only to a settings manager, and only for one rule', () => {
    mocks.permissions = new Set(['cases:write']);
    const { rerender } = render(<EventActivityActions caseRecord={CASE} />);
    expect(screen.queryByRole('button', { name: /Send this rule/ })).not.toBeInTheDocument();
    mocks.permissions = new Set(['cases:write', 'settings:manage']);
    rerender(<EventActivityActions caseRecord={{ ...CASE, rule_ids: ['a', 'b'] }} />);
    expect(screen.queryByRole('button', { name: /Send this rule/ })).not.toBeInTheDocument();
  });

  it('explains instead of drafting for a multi-rule case', async () => {
    render(<EventActivityActions caseRecord={{ ...CASE, rule_ids: ['a', 'b', ' a '] }} />);
    expect(caseRules({ rule_ids: ['a', 'b', ' a ', ''] })).toEqual(['a', 'b']);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Suppress similar' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('come from 2 rules');
    expect(within(dialog).queryByRole('button', { name: 'Draft proposal' })).not.toBeInTheDocument();
  });

  it('does not offer the allowlist for a module and says why before the click (DEMO-2)', async () => {
    const allow = vi.fn();
    const draft = vi.fn(async () => ({ ok: true, proposal: { id: 'prop-2' } as never }));
    render(
      <EventActivityActions
        caseRecord={{ ...CASE, rule_ids: ['endpoint'] }}
        ruleIsModule
        allowlistRule={allow}
        draftSuppression={draft}
      />,
    );
    expect(screen.queryByRole('button', { name: /Send this rule/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('event-activity-module-note')).toHaveTextContent(MODULE_NOTE);
    // Suppress similar stays, worded on the Logs explorer's vocabulary.
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Suppress similar' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(suppressConfirmText(1, true));
    expect(dialog).toHaveTextContent("from this case's module?");
    expect(allow).not.toHaveBeenCalled();
    expect(suppressConfirmText(3, true)).toContain('come from 3 modules');
  });

  it('waits for the triage read before offering the allowlist (leftover L4)', async () => {
    const allow = vi.fn(async () => ({ ok: true, added: true }) as never);
    // Pending: the read that says whether the value names a module has not answered yet.
    const { rerender } = render(<EventActivityActions caseRecord={CASE} ruleKindPending allowlistRule={allow} />);
    const pendingButton = screen.getByRole('button', { name: /Send this rule/ });
    expect(pendingButton).toBeDisabled();
    expect(pendingButton).toHaveAttribute('data-pending', 'true');
    const user = userEvent.setup();
    await user.click(pendingButton);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    // A settings manager without cases:write still sees the section while it waits.
    mocks.permissions = new Set(['settings:manage']);
    rerender(<EventActivityActions caseRecord={CASE} ruleKindPending allowlistRule={allow} />);
    expect(screen.getByRole('button', { name: /Send this rule/ })).toBeDisabled();
    // Answered without a rule_kind (an older server, null): offered, and the server still guards.
    rerender(<EventActivityActions caseRecord={CASE} ruleKindPending={false} allowlistRule={allow} />);
    const ready = screen.getByRole('button', { name: /Send this rule/ });
    expect(ready).toBeEnabled();
    expect(ready).not.toHaveAttribute('data-pending');
    await user.click(ready);
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(allowlistConfirmText('web-scan'));
    // Answered as a module: not offered at all.
    rerender(<EventActivityActions caseRecord={CASE} ruleKindPending={false} ruleIsModule allowlistRule={allow} />);
    expect(screen.queryByRole('button', { name: /Send this rule/ })).not.toBeInTheDocument();
    expect(allow).not.toHaveBeenCalled();
  });

  it('says the module note only to a settings manager', () => {
    mocks.permissions = new Set(['cases:write']);
    const { rerender } = render(<EventActivityActions caseRecord={CASE} ruleIsModule />);
    expect(screen.queryByTestId('event-activity-module-note')).not.toBeInTheDocument();
    mocks.permissions = new Set(['settings:manage']);
    rerender(<EventActivityActions caseRecord={CASE} ruleIsModule />);
    expect(screen.getByTestId('event-activity-module-note')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send this rule/ })).not.toBeInTheDocument();
  });

  it('links to the asset criticality editor', async () => {
    render(<EventActivityActions caseRecord={CASE} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Set asset criticality' }));
    expect(mocks.navigate).toHaveBeenCalledWith('settings', { section: 'detection', anchor: 'detection-asset' });
  });

  it('has no axe violations', async () => {
    const { container } = render(<EventActivityActions caseRecord={CASE} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
