/**
 * The Workspace's one step inspector (Round 20 CHATUI D14, SPEC 5.7, acceptance A22).
 *
 * Inspect on a step of one answer, then on a step of another answer, swaps the record in
 * ONE sheet (never two) at the `record` width; the sheet is non-modal when the frame minus
 * 560 minus the rail zone keeps 640px, modal otherwise; focus goes back to the Inspect
 * button used; a new conversation closes it; without a host (the Case Manager embed) a
 * message keeps its own per-turn modal sheet.
 */
import * as React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  announce: vi.fn(),
  navigate: vi.fn(),
  getStepObservation: vi.fn(),
  listChatFeedback: vi.fn(),
}));

vi.mock('@/soc/prefs', () => ({ useOptionalPrefs: () => null }));
vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => mocks.announce }));
vi.mock('@/soc/router', () => ({ useNavigateOptional: () => mocks.navigate }));
vi.mock('@/soc/auth', () => ({ useOptionalAuth: () => ({ hasPermission: () => true, username: 'analyst' }) }));
vi.mock('../../chat-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../chat-api')>();
  return { ...actual, getStepObservation: mocks.getStepObservation, listChatFeedback: mocks.listChatFeedback };
});

import { layerReady } from '@/test/radix-layer';
import { TooltipProvider } from '@/ui/tooltip';
import { Message } from '../../message/Message';
import { resetAnswerFeedbackForTests } from '../../message/feedback';
import { assistantItem, response, step, stubEngine } from '../../message/__tests__/fixtures';
import { INSPECTOR_WIDTH_PX, InspectorHost, inspectorBeside, inspectorInsetPx, railZonePx } from '../InspectorHost';
import { C_MIN, RAIL_TOTAL, STRIP_TOTAL } from '../useChatGeometry';

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.listChatFeedback.mockReturnValue(new Promise(() => undefined));
  mocks.getStepObservation.mockReturnValue(new Promise(() => undefined));
  resetAnswerFeedbackForTests();
});

const FIRST = assistantItem({
  messageId: 'm-first',
  response: response({ steps: [step(1, { label: 'Searched logs' }), step(2, { label: 'Counted cases', tool: 'case_stats', observation_ref: 'o2:turn-1' })] }),
});
const SECOND = assistantItem({
  messageId: 'm-second',
  response: response({ steps: [step(1, { label: 'Read SOC metrics', tool: 'soc_metrics', observation_ref: 'o1:turn-2' })] }),
});

function Two({
  beside = false,
  conversationKey = 'conv-1',
  onShownChange,
}: {
  beside?: boolean;
  conversationKey?: string;
  onShownChange?: (shown: boolean) => void;
}) {
  const engine = React.useMemo(() => stubEngine({ conversationId: 'conv-1' }), []);
  return (
    <TooltipProvider>
      <InspectorHost beside={beside} busy={false} conversationKey={conversationKey} onShownChange={onShownChange}>
        <Message latest={false} headingId="h-1" engine={engine} item={FIRST} question="First question" />
        <Message latest headingId="h-2" engine={engine} item={SECOND} question="Second question" />
      </InspectorHost>
    </TooltipProvider>
  );
}

async function openRunLogs(user: ReturnType<typeof userEvent.setup>) {
  // Round 20 D5: the process line at the top of each answer opens its run log.
  for (const lead of screen.getAllByTestId('process-lead')) {
    await user.click(lead);
  }
}

// I43: the step inspector is a lazy chunk. Load it once before the file, so a case's one second
// wait for it never covers the chunk's first, cold load.
beforeAll(async () => {
  await import('@/soc/chat/message/StepInspector');
});

describe('inspectorBeside (5.7)', () => {
  it('is non-modal only when 640px stay uncovered beside the 560px sheet', () => {
    expect(INSPECTOR_WIDTH_PX).toBe(560);
    expect(railZonePx('docked')).toBe(RAIL_TOTAL);
    expect(railZonePx('strip')).toBe(STRIP_TOTAL);
    expect(railZonePx('sheet')).toBe(0);
    expect(railZonePx(null)).toBe(0);
    const edge = INSPECTOR_WIDTH_PX + C_MIN;
    expect(inspectorBeside(edge, 'sheet')).toBe(true);
    expect(inspectorBeside(edge - 1, 'sheet')).toBe(false);
    expect(inspectorBeside(edge + RAIL_TOTAL, 'docked')).toBe(true);
    expect(inspectorBeside(edge + RAIL_TOTAL - 1, 'docked')).toBe(false);
    expect(inspectorBeside(edge + STRIP_TOTAL, 'strip')).toBe(true);
    // The reference widths: 1440 with the rail docked is modal; 1920 with the strip beside.
    expect(inspectorBeside(1440, 'docked')).toBe(false);
    expect(inspectorBeside(1920, 'strip')).toBe(true);
    expect(inspectorBeside(0, null)).toBe(false);
    expect(inspectorBeside(Number.NaN, null)).toBe(false);
  });
});

describe('inspectorInsetPx (review X1)', () => {
  it('gives the conversation an end margin of the overlap only while a non-modal sheet is shown', () => {
    // Beside and shown: the whole 560px sheet overlaps the conversation.
    expect(inspectorInsetPx(true, true, 0)).toBe(INSPECTOR_WIDTH_PX);
    // An open report split already holds part of the overlap (a 360px panel and its 9px handle).
    expect(inspectorInsetPx(true, true, 369)).toBe(INSPECTOR_WIDTH_PX - 369);
    // A split as wide as the sheet leaves nothing to give way.
    expect(inspectorInsetPx(true, true, 600)).toBe(0);
    // Closed, or modal over the page: nothing moves.
    expect(inspectorInsetPx(false, true, 0)).toBe(0);
    expect(inspectorInsetPx(true, false, 0)).toBe(0);
  });

  it('the host says when a record is shown and when it closes', async () => {
    const user = userEvent.setup();
    const shown = vi.fn();
    render(<Two beside onShownChange={shown} />);
    expect(shown).toHaveBeenLastCalledWith(false);
    await openRunLogs(user);
    // I52: the inspector is a lazy component; outside act it would draw after the click and
    // become the top layer, the one that takes Escape, on a later re-render that a non-modal
    // sheet shows no sign of. Inside act its load and that re-render finish before act returns.
    await act(() => user.click(screen.getByRole('button', { name: 'Inspect step 2: Counted cases' })));
    expect(screen.getByTestId('step-inspector')).toBeInTheDocument();
    expect(shown).toHaveBeenLastCalledWith(true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(shown).toHaveBeenLastCalledWith(false));
  });
});

describe('InspectorHost (A22)', () => {
  it('swaps the record in one sheet across two answers, at the record width', async () => {
    const user = userEvent.setup();
    render(<Two />);
    await openRunLogs(user);
    await user.click(screen.getByRole('button', { name: 'Inspect step 2: Counted cases' }));
    let sheets = await screen.findAllByTestId('step-inspector');
    expect(sheets).toHaveLength(1);
    expect(within(sheets[0]).getByText('Step 2: Counted cases')).toBeInTheDocument();
    expect(sheets[0].className.split(/\s+/)).toContain('max-w-[35rem]');
    expect(sheets[0]).toHaveAttribute('data-sheet-kind', 'inspector');

    // The other answer's step swaps the record in place (a modal sheet hides the page, so
    // the second Inspect is reached through the DOM, as a pointer would).
    const other = document.querySelector<HTMLButtonElement>('[aria-label="Inspect step 1: Read SOC metrics"]');
    expect(other).not.toBeNull();
    act(() => other!.click());
    await waitFor(() => expect(screen.getByText('Step 1: Read SOC metrics')).toBeInTheDocument());
    sheets = screen.getAllByTestId('step-inspector');
    expect(sheets).toHaveLength(1);
    expect(within(sheets[0]).queryByText('Step 2: Counted cases')).toBeNull();
    await waitFor(() => expect(mocks.getStepObservation).toHaveBeenLastCalledWith('conv-1', 'm-second', 1, expect.anything()));
  });

  it('is non-modal beside the conversation when the host says so, modal otherwise', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Two beside />);
    await openRunLogs(user);
    await user.click(screen.getByRole('button', { name: 'Inspect step 2: Counted cases' }));
    const region = await screen.findByTestId('step-inspector');
    expect(region).toHaveAttribute('data-sheet-modal', 'false');
    expect(screen.queryByRole('dialog')).toBeNull();
    // Beside it, the other answer's Inspect stays usable by role.
    await user.click(screen.getByRole('button', { name: 'Inspect step 1: Read SOC metrics' }));
    expect(await screen.findByText('Step 1: Read SOC metrics')).toBeInTheDocument();
    expect(screen.getAllByTestId('step-inspector')).toHaveLength(1);
    unmount();

    render(<Two beside={false} />);
    await openRunLogs(user);
    await user.click(screen.getByRole('button', { name: 'Inspect step 2: Counted cases' }));
    expect(await screen.findByTestId('step-inspector')).toHaveAttribute('data-sheet-modal', 'true');
  });

  it('returns focus to the Inspect button that opened it', async () => {
    const user = userEvent.setup();
    render(<Two />);
    await openRunLogs(user);
    const inspect = screen.getByRole('button', { name: 'Inspect step 2: Counted cases' });
    await user.click(inspect);
    // I57: without a host beside it the inspector is a modal sheet, a lazy component that draws
    // outside act when this case runs first; Escape waits until it is the top layer.
    await layerReady(await screen.findByTestId('step-inspector'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('step-inspector')).toBeNull());
    await waitFor(() => expect(inspect).toHaveFocus());
  });

  it('closes when the conversation changes', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Two beside />);
    await openRunLogs(user);
    await user.click(screen.getByRole('button', { name: 'Inspect step 2: Counted cases' }));
    await screen.findByTestId('step-inspector');
    rerender(<Two beside conversationKey="conv-2" />);
    await waitFor(() => expect(screen.queryByTestId('step-inspector')).toBeNull());
  });

  it('without a host a message keeps its own modal sheet (the Case Manager embed)', async () => {
    const user = userEvent.setup();
    const engine = stubEngine({ conversationId: 'conv-1' });
    render(
      <TooltipProvider>
        <Message latest compact headingId="h-1" engine={engine} item={FIRST} question="First question" />
      </TooltipProvider>,
    );
    await openRunLogs(user);
    await user.click(screen.getByRole('button', { name: 'Inspect step 2: Counted cases' }));
    const sheet = await screen.findByTestId('step-inspector');
    expect(sheet).not.toHaveAttribute('data-sheet-kind');
    expect(screen.getByRole('dialog')).toBe(sheet);
  });
});
