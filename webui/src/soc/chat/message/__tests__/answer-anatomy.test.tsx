/**
 * The answer's anatomy (Round 20 CHATUI D5, D13, D40; SPEC 5.3, 6.6 to 6.8; A11, A12, A14,
 * A15): the process line leads every assistant turn, it is the same node from the first
 * stream event to the settled answer, its words follow the turn's state, the run log under
 * it opens and closes by the rules of A14, and the action row under the answer carries no
 * lead and keeps every control in one DOM order at every width.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import type { ChatResponse } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { Message, type MessageProps } from '../Message';
import type { ChatAssistantItem, ChatLiveTurn } from '../../useChatEngine';
import { USAGE, assistantItem, response, runningItem, step, stubEngine } from './fixtures';

function ui(props: Partial<MessageProps> & Pick<MessageProps, 'item'>) {
  return (
    <TooltipProvider>
      <Message latest headingId="h-a1" engine={props.engine ?? stubEngine()} {...props} />
    </TooltipProvider>
  );
}

function renderMessage(props: Partial<MessageProps> & Pick<MessageProps, 'item'>) {
  const view = render(ui(props));
  return { ...view, again: (next: Partial<MessageProps> & Pick<MessageProps, 'item'>) => view.rerender(ui(next)) };
}

type LiveStep = ChatLiveTurn['steps'][number];
const liveTool = (index: number, label = 'Searched logs', status: LiveStep['status'] = 'ok'): LiveStep => ({
  index,
  ordinal: index,
  kind: 'tool',
  tool: 'search_logs',
  label,
  params: { window: 'last 24h' },
  group: null,
  status,
  result: status === 'running' ? null : step(index, { label }),
  startedAt: 0,
});
const liveModel = (index: number, label = 'Thinking'): LiveStep => ({
  index,
  ordinal: null,
  kind: 'model',
  tool: null,
  label,
  params: {},
  group: null,
  status: 'running',
  result: null,
  startedAt: 0,
});

const line = () => screen.getByTestId('process-line');
const mark = () => line().firstElementChild as HTMLElement;

describe('the process line while the turn runs (A11)', () => {
  it('reads "Working" before the first lookup, its mark in the working form', () => {
    renderMessage({ item: runningItem() });
    expect(screen.getByTestId('run-log-header')).toHaveTextContent(/^Working$/);
    expect(mark()).toHaveAttribute('data-assistant-mark', '24');
    expect(mark()).toHaveAttribute('data-mark-state', 'working');
    expect(screen.queryByTestId('run-log-usage')).toBeNull();
  });

  it('counts the lookups and shows the running tokens and cost on its end', () => {
    renderMessage({
      item: runningItem({
        steps: [liveTool(1), liveTool(2, 'Counted cases'), liveTool(3, 'Read metrics', 'running'), liveModel(4)],
        usage: { ...USAGE, total_tokens: 1200, cost: 0.002 },
      }),
    });
    expect(screen.getByTestId('run-log-header')).toHaveTextContent(/^Working, 3 lookups$/);
    expect(screen.getByTestId('run-log-usage')).toHaveTextContent(/^1\.2k tokens, \$0\.002$/);
  });

  it('adds "≈ N output tokens" while text streams', () => {
    renderMessage({ item: runningItem({ steps: [liveTool(1)], text: 'x'.repeat(1240), usage: { ...USAGE, total_tokens: 1200, cost: 0.002 } }) });
    expect(screen.getByTestId('run-log-usage')).toHaveTextContent(/≈ 310 output tokens$/);
  });

  it.each([
    [{ waiting: true }, 'Waiting for another answer to finish', 'waiting'],
    [{ connection: 'recovering' as const }, 'Connection lost. Checking whether the answer was saved', 'recovering'],
    [{ stopping: true }, 'Stopping after the current step', 'stopping'],
  ])('reads %o as its sentence with the matching mark', (extra, text, state) => {
    renderMessage({ item: runningItem(extra as Partial<ChatLiveTurn>) });
    expect(screen.getByTestId('run-log-header')).toHaveTextContent(text);
    expect(mark()).toHaveAttribute('data-mark-state', state);
    expect(line()).toHaveAttribute('data-process-state', state);
  });
});

describe('the process line once settled (A11)', () => {
  it('names what the agent did and the figures, the dots read as commas', () => {
    renderMessage({ item: assistantItem() });
    const lead = screen.getByTestId('process-lead');
    expect(screen.getByTestId('process-what')).toHaveTextContent('Searched logs, counted cases');
    const groups = Array.from(line().querySelectorAll('[data-figure-group]')).map((el) => el.textContent);
    expect(groups).toEqual(['2 lookups', '2.4 s']);
    expect(lead).toHaveAccessibleName('Searched logs, counted cases, 2 lookups, 2.4 s');
    expect(mark()).toHaveAttribute('data-mark-state', 'rest');
  });

  it('reads "Answered in …" alone for a turn without lookups', () => {
    renderMessage({ item: assistantItem({ response: response({ steps: [] }) }) });
    expect(screen.queryByTestId('process-what')).toBeNull();
    expect(line()).toHaveTextContent('Answered in 1.8 s');
  });

  it('reads "Product help" for a product answer that read no SOC data', () => {
    const help = step(1, { tool: 'app_help', label: 'Read the Help Center', query: null, coverage: null, rows: null, basis: null, sources: [] });
    renderMessage({ item: assistantItem({ response: response({ answer_kind: 'product_help', steps: [help] }) }) });
    expect(screen.getByTestId('process-what')).toHaveTextContent('Product help');
  });

  it.each([
    [{ kind: 'cancelled', message: 'Stopped by the analyst.' }, 'Stopped', 'stopped'],
    [{ kind: 'provider', message: 'The model provider failed.' }, 'Failed', 'failed'],
    [{ kind: 'partial', message: 'Some sources did not answer.' }, 'Partial', 'rest'],
  ])('puts the outcome word first for %o', (notice, word, markState) => {
    renderMessage({ item: assistantItem({ response: response({ notice: notice as ChatResponse['notice'] }) }) });
    const outcome = screen.getByTestId('turn-outcome');
    expect(outcome).toHaveTextContent(word);
    const label = screen.getByTestId('run-log-progress-label');
    expect(label.firstElementChild).toBe(outcome);
    expect(mark()).toHaveAttribute('data-mark-state', markState);
  });
});

describe('the process line leads every turn and stays one node (A12)', () => {
  const firstVisible = (article: HTMLElement) =>
    Array.from(article.children).find((child) => !child.classList.contains('sr-only')) as HTMLElement;

  it('is the first visible element while running, streaming and settled, and the same node throughout', () => {
    const engine = stubEngine();
    const running = runningItem({ steps: [liveTool(1)] });
    const view = renderMessage({ item: running, engine });
    const article = screen.getByRole('article');
    const node = line();
    expect(firstVisible(article).firstElementChild).toBe(node);

    view.again({ item: { ...running, live: { ...running.live!, text: 'Five failed logins' } }, engine });
    expect(line()).toBe(node);
    expect(firstVisible(article).firstElementChild).toBe(node);

    const settled: ChatAssistantItem = { ...running, status: 'done', live: null, response: response(), messageId: 'm-assistant-1' };
    view.again({ item: settled, engine });
    expect(line()).toBe(node);
    expect(firstVisible(article).firstElementChild).toBe(node);
  });

  it('leads a failed turn too, before its notice', () => {
    renderMessage({
      item: assistantItem({
        status: 'error',
        response: null,
        failure: { kind: 'error', message: 'The model provider failed.', retryable: true, notice: null } as ChatAssistantItem['failure'],
      }),
    });
    const article = screen.getByRole('article');
    expect(firstVisible(article).firstElementChild).toBe(line());
    expect(line()).toHaveAttribute('data-process-state', 'failed');
    expect(mark()).toHaveAttribute('data-mark-state', 'failed');
  });
});

describe('the run log under the process line (A14)', () => {
  const steps = [liveTool(1), liveModel(2)];

  it('is open while the turn runs and collapses when prose starts, staying mounted', () => {
    const running = runningItem({ steps });
    const view = renderMessage({ item: running });
    const header = screen.getByTestId('run-log-header');
    const log = document.getElementById(header.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(log).not.toHaveAttribute('hidden');

    view.again({ item: { ...running, live: { ...running.live!, text: 'Five' } } });
    expect(screen.getByTestId('run-log-header')).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(log.id)).toBe(log);
    expect(log).toHaveAttribute('hidden');
  });

  it('keeps the analyst’s choice for the rest of the turn', async () => {
    const user = userEvent.setup();
    const running = runningItem({ steps });
    const view = renderMessage({ item: running });
    // The analyst closes it before any text: it stays closed…
    await user.click(screen.getByTestId('run-log-header'));
    expect(screen.getByTestId('run-log-header')).toHaveAttribute('aria-expanded', 'false');
    // …and reopens it: prose starting does not close it again.
    await user.click(screen.getByTestId('run-log-header'));
    view.again({ item: { ...running, live: { ...running.live!, text: 'Five failed logins' } } });
    expect(screen.getByTestId('run-log-header')).toHaveAttribute('aria-expanded', 'true');
    // Settling keeps it open too.
    view.again({ item: { ...running, status: 'done', live: null, response: response(), messageId: 'm-assistant-1' } });
    expect(screen.getByTestId('process-lead')).toHaveAttribute('aria-expanded', 'true');
  });

  it('is closed on a restored answer and opens from the process line', async () => {
    const user = userEvent.setup();
    renderMessage({ item: assistantItem({ restored: true }) });
    const lead = screen.getByTestId('process-lead');
    expect(lead).toHaveAttribute('aria-expanded', 'false');
    const log = document.getElementById(lead.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(log).toHaveAttribute('hidden');
    await user.click(lead);
    expect(lead).toHaveAttribute('aria-expanded', 'true');
    expect(log).not.toHaveAttribute('hidden');
  });
});

describe('the action row (A15, D40)', () => {
  const report = () => ({
    answerInReport: true,
    canAdd: true,
    disabledReason: null,
    onToggleAnswer: vi.fn(),
    isBlockInReport: () => false,
    onToggleBlock: vi.fn(),
  });

  it('carries no lead: the lookups and the time live on the process line', () => {
    renderMessage({ item: assistantItem() });
    const row = screen.getByTestId('meta-row');
    expect(row).not.toHaveTextContent(/lookups?/);
    expect(row).not.toHaveTextContent('2.4 s');
    expect(line()).toHaveTextContent(/2 lookups/);
  });

  it('keeps Sources, the cost, In report, Copy and ⋯ in one DOM order', () => {
    renderMessage({ item: assistantItem(), report: report() as unknown as MessageProps['report'] });
    const row = screen.getByTestId('meta-row');
    const provenance = within(row).getByTestId('answer-provenance');
    expect(within(provenance).getByRole('button', { name: 'Sources 1' })).toBeInTheDocument();
    expect(within(provenance).getByTestId('usage-trigger')).toBeInTheDocument();
    const actions = within(row).getByTestId('answer-actions');
    expect(within(actions).getByRole('button', { name: 'Copy answer' })).toBeInTheDocument();
    expect(within(actions).getByTestId('answer-more-actions')).toBeInTheDocument();
    const chip = within(row).getByTestId('answer-in-report');
    // One DOM order (the wide one): provenance, In report, actions, in the row that is the
    // size container's child.
    expect(Array.from((row.firstElementChild as HTMLElement).children)).toEqual([provenance, chip, actions]);
    // Every control appears once.
    expect(within(row).getAllByRole('button', { name: 'Copy answer' })).toHaveLength(1);
    expect(screen.getAllByTestId('usage-trigger')).toHaveLength(1);
  });

  it('renders in the order it is seen once measured, so the tab order runs left to right (review C1)', () => {
    const observed: Array<() => void> = [];
    class FakeObserver {
      constructor(callback: () => void) {
        observed.push(callback);
      }
      observe() {}
      disconnect() {}
    }
    let rowWidth = 358;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const w = this.dataset.testid === 'meta-row' ? rowWidth : 0;
      return { width: w, height: 28, top: 0, left: 0, right: w, bottom: 28, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    vi.stubGlobal('ResizeObserver', FakeObserver);
    try {
      // A phone's row (358px), read before paint: Copy, the rating and ⋯ first, then In
      // report, then Sources and the cost.
      renderMessage({ item: assistantItem(), report: report() as unknown as MessageProps['report'] });
      const row = screen.getByTestId('meta-row');
      const inner = row.firstElementChild as HTMLElement;
      const ids = () => Array.from(inner.children).map((el) => (el as HTMLElement).dataset.testid);
      expect(row).toHaveAttribute('data-row-order', 'narrow');
      expect(inner).toHaveClass('flex-row');
      expect(inner).not.toHaveClass('flex-row-reverse');
      expect(ids()).toEqual(['answer-actions', 'answer-in-report', 'answer-provenance']);
      // The focus order follows: Copy comes before the cost.
      const focusables = Array.from(row.querySelectorAll<HTMLElement>('button, [href]'));
      const copy = focusables.indexOf(within(row).getByRole('button', { name: 'Copy answer' }));
      const cost = focusables.indexOf(within(row).getByTestId('usage-trigger'));
      expect(copy).toBeLessThan(cost);
      // A wide row (768px): Sources and the cost first.
      rowWidth = 768;
      act(() => observed.forEach((cb) => cb()));
      expect(row).toHaveAttribute('data-row-order', 'wide');
      expect(ids()).toEqual(['answer-provenance', 'answer-in-report', 'answer-actions']);
      // Each control is still rendered once.
      expect(within(row).getAllByRole('button', { name: 'Copy answer' })).toHaveLength(1);
    } finally {
      rect.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('reverses its two groups below 30rem and hangs the first button by its padding (class contract)', () => {
    renderMessage({ item: assistantItem(), report: report() as unknown as MessageProps['report'] });
    const row = screen.getByTestId('meta-row');
    // The 30rem swap sits on the container's child: a container query never styles its own
    // container.
    expect(row).toHaveClass('@container/meta');
    expect(row).not.toHaveClass('flex-row-reverse');
    expect(row.firstElementChild).toHaveClass('flex-row-reverse', '@[30rem]/meta:flex-row');
    // Narrow: the actions on the start edge, the provenance group on the end edge.
    expect(within(row).getByTestId('answer-actions')).toHaveClass('me-auto', '@[30rem]/meta:me-0');
    expect(within(row).getByTestId('answer-provenance')).toHaveClass('justify-end', '@[30rem]/meta:me-auto', '@[30rem]/meta:justify-start');
    // Wide: the Sources button hangs 8px so its glyph starts on the column edge.
    expect(within(row).getByRole('button', { name: 'Sources 1' })).toHaveClass('@[30rem]/meta:-ms-2');
    // Narrow: In report is its glyph alone, still named.
    const chip = within(row).getByTestId('answer-in-report');
    expect(chip).toHaveAccessibleName('In report');
    expect(within(chip).getByText('In report')).toHaveClass('sr-only', '@[30rem]/meta:not-sr-only');
  });

  it('moves nothing into ⋯: its items are the report, the case and Ask again', async () => {
    const user = userEvent.setup();
    renderMessage({ item: assistantItem(), report: report() as unknown as MessageProps['report'] });
    await user.click(screen.getByTestId('answer-more-actions'));
    const names = within(await screen.findByRole('menu'))
      .getAllByRole('menuitem')
      .map((item) => item.textContent);
    expect(names).toEqual(['Remove answer from report', 'Ask again']);
  });

  it('shows "simulated" with the cost in the Demo', () => {
    renderMessage({ item: assistantItem({ response: response({ usage: { ...USAGE, simulated: true } }) }) });
    expect(within(screen.getByTestId('answer-provenance')).getByText('simulated')).toBeInTheDocument();
  });

  it('reveals an older turn’s actions on hover or focus by opacity, never by visibility', () => {
    renderMessage({ item: assistantItem(), latest: false });
    const actions = screen.getByTestId('answer-actions');
    expect(actions).toHaveAttribute('data-actions-visibility', 'hover');
    expect(actions).toHaveClass('opacity-0', 'group-hover/turn:opacity-100', 'group-focus-within/turn:opacity-100', 'focus-within:opacity-100');
    expect(actions.className).not.toMatch(/\binvisible\b/);
  });

  it('keeps the latest turn’s actions always visible', () => {
    renderMessage({ item: assistantItem() });
    expect(screen.getByTestId('answer-actions')).toHaveAttribute('data-actions-visibility', 'always');
  });
});

