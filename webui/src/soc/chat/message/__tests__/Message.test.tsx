/**
 * Message — the assistant turn's anatomy (chat revamp SPEC §10.3): the live run log and
 * its collapse, the meta row (lookups, time, usage, legacy and simulated wording), the
 * Sources disclosure and `[D1]` markers, the notice placement table (callout, no
 * Continue chip in Round 12, locally stopped wording, D1 said once), failed turns (Retry same request vs Ask
 * again), the action visibility rule (opacity, so older turns stay keyboard-reachable),
 * follow-ups on the latest turn only, the memory line gated on `memory:manage` (a
 * removal resolves its ids first), "Run again to save", the usage popover, per-turn
 * provenance without usage, the lazy blocks and Add to report (toggles stay mounted
 * when the report is full).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';

expect.extend(toHaveNoViolations);

const { canRef, addMemoryMock, deleteMemoryMock, getMemoryMock } = vi.hoisted(() => ({
  canRef: { current: true },
  addMemoryMock: vi.fn(),
  deleteMemoryMock: vi.fn(),
  getMemoryMock: vi.fn(),
}));

vi.mock('@/soc/components/Can', () => ({ useCan: () => canRef.current }));
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: { ...actual.api, addMemory: addMemoryMock, deleteMemory: deleteMemoryMock, getMemory: getMemoryMock },
  };
});

import { TooltipProvider } from '@/ui/tooltip';
import { GALLERY_RAW } from '../../blocks/__fixtures__/gallery';
import { LOCAL_STOP_MESSAGE, Message, type MessageProps, type MessageReportBinding } from '../Message';
import { USAGE, assistantItem, response, runningItem, step, stubEngine } from './fixtures';

function renderMessage(props: Partial<MessageProps> & Pick<MessageProps, 'item'>) {
  const engine = props.engine ?? stubEngine();
  const view = render(
    <TooltipProvider>
      <Message latest headingId="h-a1" engine={engine} {...props} />
    </TooltipProvider>,
  );
  return { ...view, engine };
}

beforeEach(() => {
  canRef.current = true;
  addMemoryMock.mockReset().mockResolvedValue({});
  deleteMemoryMock.mockReset().mockResolvedValue({ ok: true, id: 'x' });
  getMemoryMock.mockReset().mockResolvedValue({ entries: [], count: 0 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Message — running', () => {
  it('shows the live header and run log rows, then collapses once answer text streams', () => {
    const item = runningItem({
      steps: [
        { index: 1, ordinal: 1, kind: 'tool', tool: 'search_logs', label: 'Searched logs', params: { window: 'last 24h' }, group: null, status: 'ok', result: step(1), startedAt: 0 },
        { index: 2, ordinal: null, kind: 'model', tool: null, label: 'Thinking', params: {}, group: null, status: 'running', result: null, startedAt: 0 },
      ],
      usage: { ...USAGE, total_tokens: 1200, cost: 0.002 },
    });
    const { rerender, engine } = renderMessage({ item });
    const header = screen.getByTestId('run-log-header');
    // Round 20 D5: the process line carries the live header, its groups drawn apart by
    // dots (the accessible text reads commas), the live usage on the right.
    expect(header).toHaveTextContent(/^Working, 1 lookup$/);
    const usage = screen.getByTestId('run-log-usage');
    expect(usage).toHaveTextContent(/^1\.2k tokens, \$0\.002$/);
    expect(usage).toHaveClass('ms-auto', 'tabular-nums');
    // The mark leads the process line, in its working form (D13).
    const line = screen.getByTestId('process-line');
    expect(line.firstElementChild).toHaveAttribute('data-assistant-mark', '24');
    expect(line.firstElementChild).toHaveAttribute('data-mark-state', 'working');
    expect(header).not.toContainElement(usage);
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(header.getAttribute('aria-controls') ?? '')).not.toHaveAttribute('hidden');
    expect(screen.getByText('Searched logs')).toBeInTheDocument();
    expect(screen.getByText('Thinking')).toBeInTheDocument();
    // Done is the check icon with an sr-only word; the time follows the label.
    expect(screen.getByText('Done')).toHaveClass('sr-only');
    expect(screen.getByText('1.2 s')).toBeInTheDocument();
    // The shared reduced-motion-aware glyph, never a page-local spinner.
    expect(screen.getAllByTestId('console-loading-glyph').length).toBeGreaterThan(0);
    // No actions or meta row while running.
    expect(screen.queryByTestId('meta-row')).toBeNull();

    const streaming = { ...item, live: { ...item.live!, text: 'Partial answer so far' } };
    rerender(
      <TooltipProvider>
        <Message latest headingId="h-a1" engine={engine} item={streaming} />
      </TooltipProvider>,
    );
    expect(screen.getByTestId('run-log-header')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('run-log-usage')).toHaveTextContent('≈ 6 output tokens');
    expect(screen.getByText('Partial answer so far')).toBeInTheDocument();
  });

  it('tells the reader when the connection dropped and the answer is being checked', () => {
    renderMessage({ item: runningItem({ connection: 'recovering' }) });
    expect(screen.getByTestId('run-log-header')).toHaveTextContent(
      'Connection lost. Checking whether the answer was saved',
    );
  });
});

describe('Message — completed', () => {
  it('renders the answer under its process line, whose disclosure reopens the run log (Round 20 D5)', () => {
    renderMessage({ item: assistantItem() });
    expect(screen.getByRole('heading', { level: 3, name: 'Assistant' })).toHaveClass('sr-only');
    expect(screen.getByText(/Five failed logins came from/)).toBeInTheDocument();
    const meta = screen.getByTestId('meta-row');
    const line = screen.getByTestId('process-line');
    const disclosure = within(line).getByRole('button', { name: /Searched logs, counted cases, 2 lookups, 2\.4 s/ });
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    const list = document.getElementById(disclosure.getAttribute('aria-controls') ?? '');
    expect(list).toHaveAttribute('hidden');
    fireEvent.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    expect(list).not.toHaveAttribute('hidden');
    expect(within(list as HTMLElement).getByText('Counted cases')).toBeInTheDocument();
    expect(within(list as HTMLElement).getByText(/newest 200 of 1,284/)).toBeInTheDocument();
    // The exact query sits behind its own disclosure, rendered as code.
    fireEvent.click(within(list as HTMLElement).getByRole('button', { name: 'Query' }));
    expect(screen.getByText('event.outcome:failure AND source.ip:10.0.0.5')).toBeInTheDocument();
    // The cost opens the usage card, which holds the tokens (Round 13 T10).
    // Its name STARTS with what it shows (WCAG 2.5.3), then the tokens (review F20).
    const cost = within(meta).getByRole('button', { name: '$0.004 · 2.1k tokens. Usage details' });
    expect(cost).toHaveTextContent(/^\$0\.004$/);
    // Figures never truncate: each group stays whole; only the "what" may truncate.
    const groups = Array.from(disclosure.querySelectorAll('[data-figure-group]'));
    expect(groups.map((g) => g.textContent)).toEqual(['2 lookups', '2.4 s']);
    for (const g of groups) expect(g).toHaveClass('shrink-0', 'whitespace-nowrap');
    expect(within(line).getByTestId('process-what')).toHaveClass('truncate');
    expect(disclosure).toHaveTextContent(/^Searched logs, counted cases, 2 lookups, 2\.4 s$/);
    // D40: the action row keeps Sources and the cost at every width (it reverses its groups
    // below 30rem, nothing moves into ⋯).
    // The swap sits on the size container's child row.
    expect(meta.firstElementChild).toHaveClass('flex-row-reverse', '@[30rem]/meta:flex-row');
    expect(within(meta).getByTestId('answer-provenance')).toContainElement(cost);
  });

  it('reads "Answered in" without lookups, "Usage not recorded" for legacy turns and "simulated" in Demo', () => {
    const { unmount } = renderMessage({
      item: assistantItem({ response: response({ steps: [], usage: { ...USAGE, simulated: true } }) }),
    });
    const meta = screen.getByTestId('meta-row');
    expect(screen.getByTestId('process-line')).toHaveTextContent('Answered in 1.8 s');
    expect(meta).toHaveTextContent('simulated');
    // In a narrow lane the cost drops (the name and card keep it) and the Demo marker
    // sits outside the truncating figure, so it can never be cut away (390 px).
    expect(meta).toHaveClass('@container/meta');
    const figure = within(meta).getByRole('button', { name: '$0.004 · 2.1k tokens · simulated. Usage details' });
    expect(figure).not.toHaveTextContent('simulated');
    expect(figure).toHaveTextContent(/^\$0\.004$/);
    const marker = within(meta).getByText('simulated');
    expect(marker).toHaveClass('shrink-0');
    expect(marker).toHaveAttribute('aria-hidden', 'true');
    unmount();

    renderMessage({ item: assistantItem({ restored: true, response: { answer: 'Legacy answer' } }) });
    // "Usage not recorded" alone: never a dash on screen (T36), never 0.
    expect(screen.getByTestId('meta-row')).toHaveTextContent('Usage not recorded');
    expect(screen.getByTestId('meta-row')).not.toHaveTextContent('—');
    expect(screen.getByTestId('meta-row')).not.toHaveTextContent(/\b0 tokens/);
  });

  it('keeps the token figure as the trigger when a turn has no cost', () => {
    renderMessage({ item: assistantItem({ response: response({ usage: { ...USAGE, cost: Number.NaN } }) }) });
    const meta = screen.getByTestId('meta-row');
    expect(within(meta).getByTestId('usage-trigger')).toHaveTextContent(/^2\.1k tokens$/);
    expect(within(meta).getByTestId('usage-trigger')).toHaveAccessibleName('2.1k tokens. Usage details');
  });

  it('discloses sources, links docs safely, names the grant a console link needs and jumps from [D1]', async () => {
    renderMessage({
      item: assistantItem({
        response: response({
          console_links: [
            { id: 'settings:admin_users', label: 'Users & roles', page: 'settings', opts: {}, allowed: false, requires: 'users:manage' },
            { id: 'page:cases', label: 'Cases', page: 'cases', opts: {}, allowed: true },
          ],
        }),
      }),
    });
    const sources = screen.getByRole('button', { name: 'Sources 3' });
    expect(sources).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Source D1' }));
    expect(sources).toHaveAttribute('aria-expanded', 'true');
    const link = screen.getByRole('link', { name: /Failed logins/ });
    expect(link).toHaveAttribute('href', '/docs/0.1/analyst/chat/');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await waitFor(() => expect(document.activeElement?.textContent).toContain('Failed logins'));
    expect(screen.getByText(/needs users:manage/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Users & roles/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Cases/ })).toBeInTheDocument();
  });

  it('shows Copy, the thumbs and ⋯ (Add to report, Ask again); older turns reveal them on hover only', async () => {
    const user = userEvent.setup();
    const report: MessageReportBinding = {
      blocks: new Set(),
      answerInReport: false,
      canAdd: true,
      onToggleAnswer: vi.fn(),
      onToggleBlock: vi.fn(),
    };
    const { engine, unmount } = renderMessage({ item: assistantItem(), report });
    const actions = screen.getByTestId('meta-row').querySelector('[data-actions-visibility]');
    expect(actions).toHaveAttribute('data-actions-visibility', 'always');
    expect(screen.getByRole('button', { name: 'Copy answer' })).toBeInTheDocument();
    // Round 13 T10: no separate report, case or ask-again icons on the row.
    expect(screen.queryByRole('button', { name: 'Add answer to report' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ask again' })).toBeNull();
    expect(screen.queryByTestId('answer-in-report')).toBeNull();
    await user.click(screen.getByTestId('answer-more-actions'));
    const menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: 'Add answer to report' }));
    expect(report.onToggleAnswer).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('answer-more-actions'));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Ask again' }));
    expect(engine.askAgain).toHaveBeenCalledTimes(1);
    unmount();

    renderMessage({ item: assistantItem(), latest: false, report: { ...report, answerInReport: true } });
    const older = screen.getByTestId('meta-row').querySelector('[data-actions-visibility]');
    expect(older).toHaveAttribute('data-actions-visibility', 'hover');
    // Opacity, never visibility: a visibility-hidden control cannot take focus.
    expect(older).toHaveClass('opacity-0');
    expect(older).not.toHaveClass('invisible');
    // While the answer is in the report an "In report" chip says so (a pressed toggle),
    // at rest even on an older turn: it sits outside the fading actions (review F6).
    const chip = screen.getByTestId('answer-in-report');
    expect(chip).toHaveAccessibleName('In report');
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(older).not.toContainElement(chip);
    let node: HTMLElement | null = chip;
    while (node && node !== screen.getByTestId('meta-row')) {
      expect(node.className).not.toMatch(/(^|\s)opacity-0(\s|$)/);
      node = node.parentElement;
    }
  });

  it('takes the answer out of the report from its "In report" chip, then focuses ⋯', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onToggleAnswer = vi.fn();
    renderMessage({
      item: assistantItem(),
      report: { blocks: new Set(), answerInReport: true, canAdd: true, onToggleAnswer, onToggleBlock: vi.fn() },
    });
    fireEvent.click(screen.getByTestId('answer-in-report'));
    expect(onToggleAnswer).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(10);
    });
    expect(document.activeElement).toBe(screen.getByTestId('answer-more-actions'));
  });

  it('keeps Copy and ⋯ keyboard-reachable on an older pre-revamp turn', async () => {
    const user = userEvent.setup();
    // A restored legacy turn: no usage, no lookups, no sources — nothing focusable
    // precedes the actions inside the turn.
    renderMessage({
      latest: false,
      item: assistantItem({ restored: true, response: response({ usage: null, steps: [], citations: [] }) }),
    });
    await user.tab();
    expect(document.activeElement).toHaveAccessibleName('Copy answer');
    await user.tab();
    expect(document.activeElement).toHaveAccessibleName('More actions');
  });

  it('never offers Add to report without a binding (case scope)', async () => {
    const user = userEvent.setup();
    renderMessage({ item: assistantItem() });
    expect(screen.queryByRole('button', { name: 'Add answer to report' })).toBeNull();
    await user.click(screen.getByTestId('answer-more-actions'));
    expect(within(await screen.findByRole('menu')).queryByRole('menuitem', { name: /report/ })).toBeNull();
  });

  it('keeps Add answer to report reachable on a full report and says why in the menu', async () => {
    const user = userEvent.setup();
    const onToggleAnswer = vi.fn();
    const full: MessageReportBinding = {
      blocks: new Set(),
      answerInReport: false,
      canAdd: false,
      disabledReason: 'Report is full (40 items)',
      onToggleAnswer,
      onToggleBlock: vi.fn(),
    };
    const { unmount } = renderMessage({ item: assistantItem(), report: full });
    await user.click(screen.getByTestId('answer-more-actions'));
    const item = within(await screen.findByRole('menu')).getByTestId('more-actions-report');
    // aria-disabled, never disabled: it stays in the reading order with its reason.
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveTextContent('Report is full (40 items)');
    // The binding answers the choice with the reason (no request).
    await user.click(item);
    expect(onToggleAnswer).toHaveBeenCalledTimes(1);
    unmount();

    // An answer already in a full report stays removable.
    renderMessage({ item: assistantItem(), report: { ...full, answerInReport: true } });
    expect(screen.getByTestId('answer-in-report')).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByTestId('answer-more-actions'));
    const remove = within(await screen.findByRole('menu')).getByTestId('more-actions-report');
    expect(remove).toHaveTextContent('Remove answer from report');
    expect(remove).not.toHaveAttribute('aria-disabled');
  });

  it('labels product help and offers follow-ups on the latest turn only (origin follow_up)', () => {
    const item = assistantItem({
      response: response({
        answer_kind: 'product_help',
        follow_ups: ['How do I add a source?'],
        steps: [step(1, { tool: 'app_help', label: 'Read the Help Center', query: null, coverage: null })],
      }),
    });
    const { engine, unmount } = renderMessage({ item });
    expect(screen.getByText('Product help')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'How do I add a source?' }));
    expect(engine.send).toHaveBeenCalledWith('How do I add a source?', { origin: 'follow_up' });
    unmount();
    renderMessage({ item, latest: false });
    expect(screen.queryByRole('group', { name: 'Suggested follow-ups' })).toBeNull();
  });
});

describe('Message — notices and failures', () => {
  // The deterministic §5.4.1 answer: no model call, so usage.calls is 0.
  const FALLBACK_USAGE = { ...USAGE, calls: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0, cost: 0, model: null, pricing_source: null };

  it('shows a budget-paused Help Center answer with its notice, never as Failed', () => {
    const message = 'AI answers are paused: the AI budget is reached. This answer comes from the Help Center at no cost.';
    renderMessage({
      item: assistantItem({
        response: response({
          answer: 'Open Settings › Sources and choose Add source.',
          answer_kind: 'product_help',
          steps: [],
          usage: FALLBACK_USAGE,
          cost: 0,
          notice: { kind: 'budget', message, retryable: false },
        }),
      }),
    });
    expect(screen.getByText('Product help')).toBeInTheDocument();
    expect(screen.getByRole('note', { name: 'AI budget reached' })).toHaveTextContent(message);
    expect(screen.getByText('Open Settings › Sources and choose Add source.')).toBeInTheDocument();
    expect(screen.getByTestId('process-line')).not.toHaveTextContent(/Failed/);
  });

  it('never calls the $0 Help Center answer Failed when the provider breaker is open', () => {
    const message = 'AI answers are paused while the model provider is failing. This answer comes from the Help Center at no cost.';
    renderMessage({
      item: assistantItem({
        response: response({
          answer: 'Open Settings › Sources and choose Add source.',
          answer_kind: 'product_help',
          steps: [],
          usage: FALLBACK_USAGE,
          cost: 0,
          notice: { kind: 'breaker', message, retryable: true },
        }),
      }),
    });
    expect(screen.getByRole('note', { name: 'The model is paused after repeated failures' })).toHaveTextContent(message);
    expect(screen.getByTestId('process-line')).not.toHaveTextContent(/Failed/);
  });

  it('never labels a capped answer Partial (a bounded-mode limit is said by its callout)', () => {
    renderMessage({
      latest: false,
      item: assistantItem({
        response: response({
          answer: 'Sources are added from Settings › Sources.',
          answer_kind: 'product_help',
          notice: { kind: 'cap', message: 'Reached this question’s limit.', retryable: false },
        }),
      }),
    });
    expect(screen.queryByRole('button', { name: /Continue/ })).toBeNull();
    expect(screen.getByRole('note', { name: 'Answer limit reached' })).toHaveTextContent('Reached this question’s limit.');
    expect(screen.getByTestId('process-line')).not.toHaveTextContent(/Partial/);
  });

  it('keeps Stopped and Failed on a billed product answer', () => {
    const { unmount } = renderMessage({
      item: assistantItem({
        response: response({
          answer: 'Sources are added from',
          answer_kind: 'product_help',
          notice: { kind: 'cancelled', message: 'Stopped before the answer finished.', retryable: false },
        }),
      }),
    });
    expect(screen.getByTestId('process-line')).toHaveTextContent(/^Stopped/);
    expect(screen.getByTestId('process-line').firstElementChild).toHaveAttribute('data-mark-state', 'stopped');
    unmount();

    renderMessage({
      item: assistantItem({
        response: response({
          answer: 'Sources are added from',
          answer_kind: 'product_help',
          notice: { kind: 'provider', message: 'The model provider stopped responding.', retryable: true },
        }),
      }),
    });
    expect(screen.getByTestId('process-line')).toHaveTextContent(/^Failed/);
    expect(screen.getByTestId('process-line').firstElementChild).toHaveAttribute('data-mark-state', 'failed');
  });

  it('puts a partial notice at the top with Retry only when retryable', () => {
    const { engine } = renderMessage({
      item: assistantItem({ response: response({ notice: { kind: 'partial', message: '2 of 3 sources answered', retryable: true } }) }),
    });
    const note = screen.getByRole('note', { name: 'Partial answer' });
    expect(note).toHaveTextContent('2 of 3 sources answered');
    fireEvent.click(within(note).getByRole('button', { name: 'Retry' }));
    expect(engine.retry).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('process-line')).toHaveTextContent(/^Partial,/);
  });

  it('never offers Continue, even on the latest capped answer (Round 12: chat has no answer limits)', () => {
    const { engine } = renderMessage({
      item: assistantItem({ response: response({ notice: { kind: 'cap', message: 'Limit reached', retryable: false } }) }),
    });
    expect(screen.queryByRole('button', { name: /Continue/ })).toBeNull();
    expect(screen.queryByText(/tokens\)/)).toBeNull();
    expect(engine.continueAnswer).not.toHaveBeenCalled();
  });

  it('says a locally stopped turn is saved later, and a D1 notice only once', () => {
    const { unmount } = renderMessage({
      stoppedLocally: true,
      item: assistantItem({
        messageId: null,
        response: response({ answer: '', message_id: null, notice: { kind: 'cancelled', message: 'Stopped before the answer finished.', retryable: false } }),
      }),
    });
    expect(screen.getByRole('note', { name: 'Stopped' })).toHaveTextContent(LOCAL_STOP_MESSAGE);
    expect(screen.getByTestId('process-line')).toHaveTextContent(/^Stopped/);
    unmount();

    const message = 'The model is not configured or its key was rejected.';
    renderMessage({
      item: assistantItem({
        messageId: null,
        response: response({ answer: message, steps: [], message_id: null, usage: null, notice: { kind: 'provider', message, retryable: true } }),
      }),
    });
    expect(screen.getAllByText(message)).toHaveLength(1);
    // A turn that billed nothing and saved nothing offers no "Ask again".
    expect(screen.queryByRole('button', { name: 'Ask again' })).toBeNull();
  });

  it('offers Retry same request for a retryable failure and Ask again otherwise', () => {
    const failure = { kind: 'http' as const, message: 'Conversation storage is temporarily unavailable.', code: 'x', status: 503, retryable: true, notice: null };
    const { engine, unmount } = renderMessage({ item: assistantItem({ status: 'error', response: null, failure }) });
    expect(screen.getByRole('note', { name: 'The assistant could not answer' })).toHaveTextContent(failure.message);
    fireEvent.click(screen.getByRole('button', { name: 'Retry same request' }));
    expect(engine.retry).toHaveBeenCalledTimes(1);
    unmount();

    const second = renderMessage({ item: assistantItem({ status: 'error', response: null, failure: { ...failure, retryable: false } }) });
    expect(screen.queryByRole('button', { name: 'Retry same request' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    expect(second.engine.askAgain).toHaveBeenCalledTimes(1);
  });

  it('offers Run again to save (honestly a re-run) only for a retryable not-saved notice', () => {
    const { engine, unmount } = renderMessage({
      item: assistantItem({ response: response({ notice: { kind: 'not_saved', message: 'Not saved to the case thread', retryable: true } }) }),
    });
    const rerun = screen.getByRole('button', { name: 'Run again to save' });
    // It says it is a new model run, not a save-only retry.
    expect(rerun).toHaveAccessibleDescription(/asks the model again and uses tokens again/);
    expect(screen.queryByRole('button', { name: 'Retry save' })).toBeNull();
    fireEvent.click(rerun);
    expect(engine.retry).toHaveBeenCalledTimes(1);
    unmount();
    renderMessage({
      item: assistantItem({ response: response({ notice: { kind: 'not_saved', message: 'Not saved to the case thread', retryable: false } }) }),
    });
    expect(screen.getByText('Not saved to the case thread')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run again to save' })).toBeNull();
  });

  it('shows the not-saved line from case_save_notice when another notice holds the top slot', () => {
    renderMessage({
      item: assistantItem({
        response: response({
          notice: { kind: 'denied', message: 'Some lookups were not run because they need permissions you do not have.', retryable: false },
          case_saved: false,
          case_save_notice: { kind: 'not_saved', message: 'The answer was not added to the case thread.', retryable: true },
        }),
      }),
    });
    expect(screen.getByText('The answer was not added to the case thread.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run again to save' })).toBeInTheDocument();
  });

  it('shows a not-saved line and a memory proposal on the same turn', () => {
    renderMessage({
      item: assistantItem({
        response: response({
          notice: { kind: 'not_saved', message: 'Not saved to the case thread', retryable: false },
          memory_proposal: { op: 'add', text: 'Jump host is 10.1.1.9', ids: [] },
        }),
      }),
    });
    expect(screen.getByText('Not saved')).toBeInTheDocument();
    expect(screen.getByText('Jump host is 10.1.1.9')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remember this' })).toBeInTheDocument();
  });
});

describe('Message — memory line', () => {
  it('confirms a proposed memory only with memory:manage', async () => {
    const item = assistantItem({ response: response({ memory_proposal: { op: 'add', text: 'VPN egress is 203.0.113.0/24', ids: [] } }) });
    const { unmount } = renderMessage({ item });
    fireEvent.click(screen.getByRole('button', { name: 'Remember this' }));
    await waitFor(() => expect(addMemoryMock).toHaveBeenCalledWith({ text: 'VPN egress is 203.0.113.0/24' }));
    expect(await screen.findByText('Saved to memory')).toBeInTheDocument();
    unmount();

    canRef.current = false;
    renderMessage({ item });
    expect(screen.getByText('VPN egress is 203.0.113.0/24')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remember this' })).toBeNull();
    expect(screen.getByText(/needs memory:manage/)).toBeInTheDocument();
  });

  it('shows exactly which facts a proposed removal forgets, and skips unknown ids', async () => {
    getMemoryMock.mockResolvedValue({
      entries: [
        { id: 'mem-1', text: 'The VPN pool is 10.8.0.0/16', source: 'human', active: true },
        { id: 'mem-other', text: 'Unrelated fact', source: 'human', active: true },
      ],
      count: 2,
    });
    const item = assistantItem({ response: response({ memory_proposal: { op: 'remove', ids: ['mem-1', 'mem-gone'] } }) });
    const { unmount } = renderMessage({ item });
    const list = await screen.findByRole('list', { name: 'Facts that would be forgotten' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['The VPN pool is 10.8.0.0/16']);
    expect(screen.queryByText('Unrelated fact')).toBeNull();
    expect(screen.getByText(/1 saved fact is no longer saved and will be skipped/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Forget this fact' }));
    await waitFor(() => expect(deleteMemoryMock).toHaveBeenCalledTimes(1));
    expect(deleteMemoryMock).toHaveBeenCalledWith('mem-1');
    expect(await screen.findByText('Removed from memory (1 saved fact)')).toBeInTheDocument();
    unmount();

    // Nothing resolvable: nothing to confirm.
    getMemoryMock.mockResolvedValue({ entries: [], count: 0 });
    renderMessage({ item: assistantItem({ response: response({ memory_proposal: { op: 'remove', ids: ['mem-gone'] } }) }) });
    expect(await screen.findByText(/None of these facts are saved any more/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Forget/ })).toBeNull();
  });

  it('never resolves or confirms a removal without memory:manage, and retries a failed lookup', async () => {
    canRef.current = false;
    const item = assistantItem({ response: response({ memory_proposal: { op: 'remove', ids: ['mem-1'] } }) });
    const { unmount } = renderMessage({ item });
    expect(screen.getByText(/needs memory:manage/)).toBeInTheDocument();
    expect(getMemoryMock).not.toHaveBeenCalled();
    unmount();

    canRef.current = true;
    getMemoryMock.mockRejectedValueOnce(new Error('Memory is unavailable'));
    renderMessage({ item });
    expect(await screen.findByText('Memory is unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Forget/ })).toBeNull();
    getMemoryMock.mockResolvedValueOnce({ entries: [{ id: 'mem-1', text: 'Fact one', source: 'human', active: true }], count: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Forget this fact' })).toBeInTheDocument();
  });

  it('echoes a legacy memory removal as a forgotten fact', () => {
    renderMessage({ item: assistantItem({ response: response({ memory_action: { op: 'remove', text: 'The legacy gateway is trusted.' } }) }) });
    expect(screen.getByText('Forgot this fact')).toBeInTheDocument();
    expect(screen.getByText('The legacy gateway is trusted.')).toBeInTheDocument();
  });
});

describe('Message — answer blocks', () => {
  it('loads the blocks lazily and wires Add to report per block', async () => {
    const onToggleBlock = vi.fn();
    renderMessage({
      item: assistantItem({ response: response({ blocks: [GALLERY_RAW[1]] }) }),
      report: { blocks: new Set(['kpis']), answerInReport: false, canAdd: true, onToggleAnswer: vi.fn(), onToggleBlock },
    });
    const blocks = await screen.findByTestId('answer-blocks', {}, { timeout: 15000 });
    expect(blocks).toHaveAttribute('data-message-id', 'm-assistant-1');
    const add = within(blocks).getByTestId('block-add-to-report');
    expect(add).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(add);
    expect(onToggleBlock).toHaveBeenCalledWith('kpis');
  });

  it('keeps block toggles mounted on a full report: in-report blocks stay removable', async () => {
    const onToggleBlock = vi.fn();
    renderMessage({
      item: assistantItem({ response: response({ blocks: [GALLERY_RAW[1]] }) }),
      report: {
        blocks: new Set(['kpis']),
        answerInReport: false,
        canAdd: false,
        disabledReason: 'Report is full (40 items)',
        onToggleAnswer: vi.fn(),
        onToggleBlock,
      },
    });
    const blocks = await screen.findByTestId('answer-blocks', {}, { timeout: 15000 });
    const toggle = within(blocks).getByTestId('block-add-to-report');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle).not.toHaveAttribute('aria-disabled');
    fireEvent.click(toggle);
    expect(onToggleBlock).toHaveBeenCalledWith('kpis');
  });

  it("passes a full report's reason to a block that is not in it (aria-disabled + description)", async () => {
    renderMessage({
      item: assistantItem({ response: response({ blocks: [GALLERY_RAW[1]] }) }),
      report: {
        blocks: new Set<string>(),
        answerInReport: false,
        canAdd: false,
        disabledReason: 'Report is full (40 items)',
        onToggleAnswer: vi.fn(),
        onToggleBlock: vi.fn(),
      },
    });
    const blocks = await screen.findByTestId('answer-blocks', {}, { timeout: 15000 });
    const toggle = within(blocks).getByTestId('block-add-to-report');
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    expect(toggle).toHaveAccessibleDescription('Report is full (40 items)');
  });

  it('renders a pre-revamp table through the same block path', async () => {
    renderMessage({
      item: assistantItem({
        restored: true,
        response: { answer: 'Legacy rows', table: { columns: ['host', 'count'], rows: [['web-01', 4]] } },
      }),
    });
    expect(await screen.findByText('web-01', {}, { timeout: 15000 })).toBeInTheDocument();
  });
});

describe('Message — usage and provenance', () => {
  it('opens the usage details on click as a labelled dialog (touch and keyboard friendly)', async () => {
    const user = userEvent.setup();
    renderMessage({ item: assistantItem() });
    await user.click(screen.getByRole('button', { name: /Usage details$/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Usage details' });
    expect(dialog).toHaveTextContent('Input tokens');
    expect(dialog).toHaveTextContent('gpt-test');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Usage details' })).toBeNull());
  });

  it('names the model and source a turn without usage ran on', () => {
    renderMessage({
      item: assistantItem({
        restored: true,
        response: response({ usage: null, steps: [], effective_model: 'gpt-legacy', effective_source_name: 'Wazuh prod' }),
      }),
    });
    const meta = screen.getByTestId('meta-row');
    expect(meta).toHaveTextContent('Usage not recorded');
    expect(meta).not.toHaveTextContent('—');
    expect(within(meta).getAllByTestId('turn-provenance').map((node) => node.textContent)).toEqual(['gpt-legacy', 'Wazuh prod']);
  });
});

describe('Message — accessibility', () => {
  it('has no detectable violations when completed with sources open', async () => {
    const { container } = renderMessage({
      item: assistantItem({ response: response({ follow_ups: ['Show the hosts'] }) }),
      report: { blocks: new Set(), answerInReport: false, canAdd: true, onToggleAnswer: vi.fn(), onToggleBlock: vi.fn() },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sources 1' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(await axe(container)).toHaveNoViolations();
  });
});
