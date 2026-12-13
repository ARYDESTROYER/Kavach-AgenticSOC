/** Round 19 (EVR, SPEC 5.3, 4.14): the Event activity tools on a case. */
import * as React from 'react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ApiError } from '@/lib/api';
import type { Case } from '@/lib/types';

import { ALLOWLIST_CONFIRM, EventActivityActions, caseRules, suppressConfirmText } from '../EventActivityActions';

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
    expect(dialog).toHaveTextContent(ALLOWLIST_CONFIRM);
    await user.click(within(dialog).getByRole('button', { name: 'Add to the allowlist' }));
    expect(allow).toHaveBeenCalledWith('evt-1');
    expect(await screen.findByTestId('event-activity-outcome')).toHaveTextContent(
      'This rule is on the auto-forward allowlist now.',
    );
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
