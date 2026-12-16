/**
 * The chat page's copy (Round 20 CHATUI SPEC 6.12, D25, A28): every string of the states
 * table, exact. The strings the page builds (the process line, the figures, the kind view's
 * announcement) are checked through the functions that build them; the fixed strings through
 * their exported constants, else in the one source file that renders them. Nothing else in
 * the table changes wording; British spelling throughout ("centred").
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import type { ChatLiveTurn } from '../useChatEngine';
import { FOLLOW_UPS_LABEL, FOLLOW_UPS_NAME, WIDEN_PREFIX } from '../message/AnswerList';
import { LIVE_STATE, liveState, liveUsageGroups } from '../message/ProcessLine';
import { metaLead } from '../message/process-text';
import type { RunLogStep } from '../message/RunLog';
import { paramValue } from '../message/format';
import { ROWS_SHOWN, ROWS_SHOWN_NAME, kindChoiceWord, kindViewAnnouncement } from '../blocks/renderers/KindView';
import { ALL_KINDS_WORD } from '@/lib/record-kind';

const CHAT = path.resolve(__dirname, '..');
const source = (file: string) => readFileSync(path.join(CHAT, file), 'utf8');

/** Each fixed string, exact, in the file that renders it. */
const FIXED: Array<[string, string]> = [
  ['workspace/ChatWorkspace.tsx', "'Chat'"],
  ['workspace/StartLayout.tsx', 'Ask about cases, logs, metrics or this console.'],
  ['workspace/StartLayout.tsx', "Couldn't load suggestions."],
  ['workspace/StartLayout.tsx', 'Answers can be wrong. Check the evidence.'],
  ['message/Transcript.tsx', 'Restoring conversation'],
  ['message/Transcript.tsx', 'Loading the saved answers and their evidence.'],
  ['workspace/ChatWorkspace.tsx', 'Could not restore this conversation'],
  ['workspace/ChatWorkspace.tsx', 'Start new chat'],
  ['workspace/ChatWorkspace.tsx', 'Conversation not found'],
  ['workspace/ChatWorkspace.tsx', 'This conversation is no longer available (deleted or removed by the 50-conversation limit).'],
  ['message/RunLog.tsx', 'Reading your question…'],
  ['message/RunLog.tsx', 'Choosing lookups…'],
  ['message/RunLog.tsx', "'Thinking'"],
  ['message/RunLog.tsx', 'Writing the answer'],
  ['message/Message.tsx', 'Stopped. The saved version appears after refresh.'],
  ['message/Message.tsx', 'The assistant could not answer'],
  ['message/Message.tsx', "'Connection lost'"],
  ['message/Message.tsx', 'Retry same request'],
  ['message/Message.tsx', "'Ask again'"],
  ['message/ProcessLine.tsx', "'Product help'"],
  ['composer/OfflineLine.tsx', 'You seem to be offline. Sending may fail until the connection is back.'],
  ['workspace/HistoryRail.tsx', 'No previous conversations'],
  ['workspace/HistoryRail.tsx', 'A conversation appears here after its first answer.'],
  ['workspace/HistoryRail.tsx', 'No matching conversations'],
  ['workspace/HistoryRail.tsx', 'Search looks at titles, questions, answers and chart titles.'],
  ['workspace/ScopeLine.tsx', "'Read-only'"],
  ['message/lane.ts', 'Charts and tables stay in the column'],
  ['message/lane.ts', 'Charts and tables wider, centred'],
  ['message/lane.ts', 'Charts and tables fill the space (default)'],
];

describe('the fixed strings of 6.12 (A28)', () => {
  it.each(FIXED)('%s renders %s', (file, text) => {
    expect(source(file)).toContain(text);
  });
});

describe('the process line’s words (A28)', () => {
  const live = (extra: Partial<ChatLiveTurn> = {}) =>
    ({ steps: [], usage: null, text: '', stopping: false, connection: 'open', ...extra }) as unknown as ChatLiveTurn;

  it('names the running states exactly', () => {
    expect(LIVE_STATE).toEqual({
      working: 'Working',
      recovering: 'Connection lost. Checking whether the answer was saved',
      stopping: 'Stopping after the current step',
      waiting: 'Waiting for another answer to finish',
    });
    expect(liveState(live()).text).toBe('Working');
    expect(liveState(live({ waiting: true })).text).toBe('Waiting for another answer to finish');
  });

  it('reads the running totals as "1.2k tokens", "$0.002" and "≈ 310 output tokens"', () => {
    const usage = { total_tokens: 1200, cost: 0.002, estimated: false, simulated: false } as ChatLiveTurn['usage'];
    expect(liveUsageGroups(live({ usage, text: 'x'.repeat(1240) }))).toEqual(['1.2k tokens', '$0.002', '≈ 310 output tokens']);
  });

  it('reads the settled figures as "4 lookups · 6.2 s" and "Answered in 1.1 s"', () => {
    const step = (index: number, ms: number): RunLogStep =>
      ({ index, kind: 'tool', label: 'Searched logs', status: 'ok', result: { duration_ms: ms } }) as unknown as RunLogStep;
    expect(metaLead([step(1, 1500), step(2, 1500), step(3, 1600), step(4, 1600)], null, null)).toBe('4 lookups · 6.2 s');
    expect(metaLead([], { latency_ms: 1100 } as never, null)).toBe('Answered in 1.1 s');
    expect(metaLead([step(1, 1200)], null, 'Stopped')).toBe('Stopped · 1 lookup · 1.2 s');
  });
});

describe('the answer’s list and the kind view (A28)', () => {
  it('labels the follow-ups and the widening rows', () => {
    expect(FOLLOW_UPS_LABEL).toBe('Follow-ups');
    expect(FOLLOW_UPS_NAME).toBe('Suggested follow-ups');
    expect(WIDEN_PREFIX).toBe('Widen the search:');
  });

  it('names the kind view and its announcement', () => {
    expect(ROWS_SHOWN).toBe('Rows shown');
    expect(ROWS_SHOWN_NAME).toBe('Rows shown by kind');
    expect(ALL_KINDS_WORD).toBe('All kinds');
    expect(['all', 'alert', 'event', 'undeclared'].map((c) => kindChoiceWord(c as never))).toEqual(['All kinds', 'Alerts', 'Events', 'Undeclared']);
    expect(kindViewAnnouncement(2, 5, 'alert')).toBe('Showing 2 of 5 rows (Alerts)');
  });

  it('reads the run log’s Group by value as "record kind"', () => {
    expect(paramValue('record_kind', 'group_by')).toBe('record kind');
    expect(paramValue('alert', 'record_kind')).toBe('Alerts');
    // The tool's stored values only (LOGS's `@/lib/record-kind`); `any` reads "All kinds", and a
    // cell word is no stored value, so it reads as sent (the part 1 raw-label acceptance is gone).
    expect(paramValue('any', 'record_kind')).toBe(ALL_KINDS_WORD);
    expect(paramValue('undeclared', 'record_kind')).toBe('Undeclared');
    expect(paramValue('Alert', 'record_kind')).toBe('Alert');
  });
});
