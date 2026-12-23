/**
 * Why this runbook, the details sheet (Round 21, R21-RBS SPEC 8.4, 9.3, 10 and 12.4): factor
 * bars and the Explain trigger, shared words, the AI shortlist with its reason marked AI text,
 * Other methods with the honesty line, the phone list, and no axe violation.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';

expect.extend(toHaveNoViolations);

const h = vi.hoisted(() => ({ getCaseRunbookSelection: vi.fn() }));
vi.mock('@/lib/api-runbooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-runbooks')>()),
  getCaseRunbookSelection: h.getCaseRunbookSelection,
}));

import type { RunbookSelectionRecord } from '@/lib/types-runbooks';
import { makeRun } from '@/soc/runbooks/run/__tests__/fixtures';

import { SelectionDetailsSheet } from '../SelectionDetailsSheet';
import { AI, CASE_SELECTION, SCORED, SIMILAR } from './fixtures';

beforeEach(() => {
  h.getCaseRunbookSelection.mockReset().mockResolvedValue(CASE_SELECTION);
});

function renderSheet(record: RunbookSelectionRecord | null) {
  return render(
    <SelectionDetailsSheet open onOpenChange={vi.fn()} run={makeRun()} record={record} explanation={null} titleOf={() => null} />,
  );
}

/** Other methods lands after the sheet opens; wait for it so no update escapes the test. */
async function otherMethodsLanded() {
  await screen.findByRole('list', { name: 'What each method would choose now' });
}

describe('SelectionDetailsSheet', () => {
  it('draws each Weighted score factor with its number and explains the score', async () => {
    const user = userEvent.setup();
    renderSheet(SCORED);
    const sheet = screen.getByTestId('selection-details-sheet');
    const bars = within(sheet).getByRole('list', { name: 'Weighted score factors' });
    const rows = within(bars).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Technique T1110, reported by the source0.40',
      'Entity type User0.08',
      'Priority 500.025',
    ]);
    // The bar is drawn for the eye only; the row's words carry the value.
    expect(rows[0].querySelector('[aria-hidden]')).not.toBeNull();
    expect(sheet).toHaveTextContent('How Weighted score works');
    // The score sentence is said once, beside its explanation, not again in the lines above.
    expect(sheet.textContent?.match(/against a bar of/g)).toHaveLength(1);
    await user.hover(within(sheet).getByText('0.505'));
    expect(h.getCaseRunbookSelection).toHaveBeenCalledWith('case-1', expect.anything());
    await otherMethodsLanded();
  });

  it('shows the words both share and the closeness of the next runbook', async () => {
    renderSheet(SIMILAR);
    const sheet = screen.getByTestId('selection-details-sheet');
    expect(within(sheet).getByRole('heading', { name: 'Words both share' })).toBeInTheDocument();
    for (const term of ['brute', 'force', 'password']) expect(within(sheet).getByText(term)).toBeInTheDocument();
    expect(sheet).toHaveTextContent('From the detection name LP QRadar: SSH brute force and the techniques T1110.');
    const bars = within(sheet).getByRole('list', { name: 'Similar description closeness' });
    expect(within(bars).getAllByRole('listitem')).toHaveLength(2);
    expect(sheet.textContent?.match(/for the next runbook/g)).toHaveLength(1);
    await otherMethodsLanded();
  });

  it("lists the AI's shortlist and marks its reason as AI text", async () => {
    renderSheet(AI);
    const sheet = screen.getByTestId('selection-details-sheet');
    expect(within(sheet).getByRole('heading', { name: 'Shortlist' })).toBeInTheDocument();
    // The run's own runbook by its title, another the case cannot name by its id (review RBS-X19).
    const items = within(sheet).getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual(expect.arrayContaining(['Brute force and password spray', 'account-takeover', 'generic']));
    expect(sheet).toHaveTextContent('Reason (AI text):');
    expect(sheet).toHaveTextContent('The sign-ins failed for many accounts from one address.');
    expect(sheet).toHaveTextContent('How AI picks from a shortlist works');
    await otherMethodsLanded();
  });

  it('shows the Rules paragraphs for an older run', async () => {
    renderSheet(null);
    const sheet = screen.getByTestId('selection-details-sheet');
    expect(sheet).toHaveTextContent('How Rules works');
    expect(sheet).toHaveTextContent('The most specific match wins');
    await otherMethodsLanded();
  });

  it('loads Other methods with the honesty line for an older case', async () => {
    h.getCaseRunbookSelection.mockResolvedValue({
      ...CASE_SELECTION,
      facts_recorded: false,
      note: 'This case was created before rule names and techniques were recorded, so Weighted score, Similar description and AI picks from a shortlist see only its rule values here.',
    });
    renderSheet(SCORED);
    expect(await screen.findByText(/This case was created before rule names and techniques were recorded/)).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { baseElement } = renderSheet(SCORED);
    await screen.findByRole('list', { name: 'What each method would choose now' });
    expect(await axe(baseElement)).toHaveNoViolations();
  });
});
