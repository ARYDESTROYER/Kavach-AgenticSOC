/**
 * Structure check of the rebuilt answer (Round 20 CHATUI A31, renamed from the axe claim):
 * jsdom axe finds no structural violation (names, roles, landmarks, duplicate ids) on a
 * settled answer with a chart and a table, an answer with a record-kind table and its kind
 * view, a running turn, a failed turn's notice, the step inspector and the offline line.
 * jsdom cannot compute colour, so contrast and both themes are M7's (`measure-chat.mjs`).
 * The start (hero and docked), the history rail and Sheet and the report panel keep their
 * own axe checks (`StartScreen.test.tsx`, `HistoryRail.test.tsx`, `report.a11y.test.tsx`,
 * `pages/__tests__/Chat.test.tsx`).
 */
import { render, screen, waitFor } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));
vi.mock('../chat-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../chat-api')>();
  return { ...actual, getStepObservation: vi.fn(() => new Promise(() => undefined)) };
});

import type { ChatAssistantItem } from '../useChatEngine';
import type { ChatResponse } from '@/lib/types';
import { AnnouncerProvider } from '@/soc/components/announcer';
import { TooltipProvider } from '@/ui/tooltip';
import golden from '../blocks/__fixtures__/record-kind.golden.json';
import { galleryBlock } from '../blocks/__fixtures__/gallery';
import { OfflineLine } from '../composer/OfflineLine';
import { Message } from '../message/Message';
import { StepInspector } from '../message/StepInspector';
import { stepsFromResponse } from '../message/RunLog';
import { assistantItem, response, runningItem, step, stubEngine } from '../message/__tests__/fixtures';

expect.extend(toHaveNoViolations);

function duplicateIds(root: HTMLElement): string[] {
  const seen = new Map<string, number>();
  root.querySelectorAll('[id]').forEach((el) => seen.set(el.id, (seen.get(el.id) ?? 0) + 1));
  return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
}

function show(items: ChatAssistantItem[]) {
  return render(
    <AnnouncerProvider>
      <TooltipProvider>
        <main>
          {items.map((item, index) => (
            <Message key={item.key} latest={index === items.length - 1} headingId={`h-${index}`} engine={stubEngine()} item={item} />
          ))}
        </main>
      </TooltipProvider>
    </AnnouncerProvider>,
  );
}

const blocks = (list: unknown[]) => response({ blocks: list as ChatResponse['blocks'], follow_ups: ['Which hosts were involved?', 'Compare with last week'] });

describe('the answer’s structure (A31)', () => {
  it('a settled answer with a chart and a table', { timeout: 15000 }, async () => {
    const { container } = show([assistantItem({ response: blocks([galleryBlock('mtta-trend'), galleryBlock('signins')]) })]);
    await waitFor(() => expect(screen.queryByTestId('blocks-loading')).toBeNull(), { timeout: 8000 });
    expect(duplicateIds(container)).toEqual([]);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('an answer with a record-kind table and its kind view', async () => {
    const { container } = show([assistantItem({ response: blocks(golden.search_table) })]);
    await waitFor(() => expect(screen.getByTestId('kind-view')).toBeInTheDocument(), { timeout: 8000 });
    expect(await axe(container)).toHaveNoViolations();
  });

  it('two answers in one thread mint no id twice', async () => {
    const a = assistantItem({ messageId: 'm-a', response: blocks([galleryBlock('signins')]) });
    const b = assistantItem({ messageId: 'm-b', response: blocks([galleryBlock('signins')]) });
    const { container } = show([a, b]);
    await waitFor(() => expect(screen.queryByTestId('blocks-loading')).toBeNull(), { timeout: 8000 });
    expect(duplicateIds(container)).toEqual([]);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('a running turn', async () => {
    const running = runningItem({
      steps: [
        { index: 1, ordinal: 1, kind: 'tool', tool: 'search_logs', label: 'Searched logs', params: { window: 'last 24h' }, group: null, status: 'ok', result: step(1), startedAt: 0 },
        { index: 2, ordinal: null, kind: 'model', tool: null, label: 'Thinking', params: {}, group: null, status: 'running', result: null, startedAt: 0 },
      ],
    });
    const { container } = show([running]);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('a failed turn’s notice', async () => {
    const failed = assistantItem({
      status: 'error',
      response: null,
      failure: { kind: 'error', message: 'The model provider failed.', retryable: true, notice: null } as ChatAssistantItem['failure'],
    });
    const { container } = show([failed]);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('the step inspector', async () => {
    const [inspected] = stepsFromResponse([step(1)]);
    render(
      <TooltipProvider>
        <StepInspector step={inspected} open conversationId="conv-1" messageId="m-1" onOpenChange={() => undefined} onAsk={() => undefined} />
      </TooltipProvider>,
    );
    const sheet = await screen.findByTestId('step-inspector');
    expect(await axe(sheet)).toHaveNoViolations();
  });

  it('the offline line', async () => {
    const { container } = render(<OfflineLine />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
