/**
 * Round 13 (SPEC-chat) pure rules of the message parts: the lane geometry (T5, T7), the
 * product words for engine values (T14), the follow-up back-off (§4.2), the run log's
 * pending lines (T20) and the block placeholders' reserved heights (T20).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  KIND_LABEL,
  caseStatusWord,
  isEngineStatusDetail,
  kindLabel,
  reasonSentence,
  sourcesChip,
  statusTransitionLabel,
} from '../../display';
import { statusLabel } from '@/soc/components/semantic-labels';

import { parseBlock } from '../../blocks/schema';
import {
  FOLLOW_UPS_BACKOFF_AFTER,
  FOLLOW_UPS_IGNORED_KEY,
  followUpLimit,
  noteFollowUpUsed,
  noteFollowUpsShown,
  resetFollowUpBackoffForTests,
} from '../follow-up-backoff';
import {
  BLOCK_PLACEMENT,
  CHAT_COL,
  COLUMN_MEASURE,
  COLUMN_PX,
  CONTENT_COL,
  LANE_WIDTH_HINT,
  PROSE_COL,
  PROSE_MEASURE,
  PROSE_PX,
  READING_COL,
  laneGutterPx,
  lanePx,
  wideBreaksOut,
} from '../lane';
import { paramValue } from '../format';
import { CHART_CONTROLS_H, CHART_PLOT_H, KPI_TILE_H, TABLE_HEADER_H, TABLE_ROW_H, TABLE_VIEW_ALL_H, placeholderBodyHeight } from '../../blocks/placeholder-geometry';
import { PENDING_TEXT, pendingLine, type RunLogStep } from '../RunLog';

describe('the one column (Round 20 CHATUI D2, D3; it replaces the Round 13 reading column and block hang)', () => {
  it('keeps prose to its own 40rem measure from the column edge (D2)', () => {
    expect(PROSE_MEASURE).toBe('40rem');
    expect(PROSE_PX).toBe(40 * 16);
    // Without a host (the embed) prose fills its column, as before (D20).
    expect(PROSE_COL).toBe('max-w-[var(--chat-prose,100%)]');
    // Model-written markdown blocks are prose too.
    expect(BLOCK_PLACEMENT).toContain('[&>*>*[data-block-width=compact][data-block-type=markdown]]:max-w-[var(--chat-prose,38rem)]');
  });

  it('measures the column at 48rem, centred, with the embed\'s 42rem start-edge fallback; CONTENT_COL byte for byte (D2, D20)', () => {
    expect(COLUMN_MEASURE).toBe('48rem');
    expect(COLUMN_PX).toBe(48 * 16);
    expect(CHAT_COL).toBe('col-start-2 col-end-3 w-full min-w-0 max-w-[var(--chat-col,42rem)] [justify-self:var(--chat-align,start)]');
    expect(READING_COL).toBe(CHAT_COL);
    expect(CONTENT_COL).toBe('col-start-2 col-end-3 min-w-0 w-full max-w-[42rem] justify-self-start');
  });

  it('hangs nothing: no block leaves the column edge by its frame (D2, D6)', () => {
    expect(BLOCK_PLACEMENT).not.toMatch(/-mx-|-ml-|-ms-/);
    expect(BLOCK_PLACEMENT).toContain('[&>*>*[data-block-width=compact]]:max-w-[var(--chat-col,42rem)]');
    expect(BLOCK_PLACEMENT).toContain('[&>*>*[data-scope-line]]:max-w-[var(--chat-col,42rem)]');
    expect(BLOCK_PLACEMENT).toContain('[&>*>*[data-block-width=wide]]:max-w-[var(--chat-wide-max,100%)]');
  });

  it('lets a wide block leave the column only where the lane is at least the column plus 8rem (D3, G9)', () => {
    expect(wideBreaksOut(895)).toBe(false);
    expect(wideBreaksOut(896)).toBe(true);
    // The reference widths of 6.1: 1440 with the navigation open, 888 px of lane: no
    // break-out; with it collapsed, 1,055 px: break-out.
    expect(wideBreaksOut(lanePx(935))).toBe(false);
    expect(wideBreaksOut(lanePx(1111))).toBe(true);
    // Comfortable caps the lane at the column: never.
    expect(wideBreaksOut(lanePx(1807, 'comfortable'))).toBe(false);
    // The lane always stays inside the conversation less its gutters.
    for (let conversation = 300; conversation <= 2600; conversation += 10) {
      expect(lanePx(conversation)).toBeLessThanOrEqual(conversation - 2 * laneGutterPx(conversation));
    }
  });

  it('describes the width choices as how wide data may grow, never pixels (D3)', () => {
    expect(LANE_WIDTH_HINT).toEqual({
      comfortable: 'Charts and tables stay in the column',
      wide: 'Charts and tables wider, centred',
      full: 'Charts and tables fill the space (default)',
    });
  });
});

describe('product words for engine values (T14)', () => {
  it('names kinds as the console does, and leaves unknown kinds as written', () => {
    expect(kindLabel('ip')).toBe('IP');
    expect(kindLabel(' Domain ')).toBe('Domain');
    expect(kindLabel('esql')).toBe('ES|QL');
    expect(kindLabel('toString')).toBe('toString');
    expect(KIND_LABEL.hash).toBe('File hash');
  });

  it('reads a status change as "Open to Escalated" (the server\'s words), and only between known statuses', () => {
    // An answer saved before Round 14 holds the engine form; it reads in the words a newer
    // answer stores (one vocabulary, SPEC §4.6.3).
    expect(statusTransitionLabel('open -> escalated')).toBe('Open to Escalated');
    expect(statusTransitionLabel('created -> new')).toBe('Created as New');
    expect(statusTransitionLabel('Open to Escalated')).toBe('Open to Escalated');
    expect(statusTransitionLabel(' Created as New ')).toBe('Created as New');
    // The StatusBadge's own words (the shared statusLabel map), never a second map (review F8).
    expect(statusTransitionLabel('needs_human -> on_hold')).toBe('Open · awaiting analyst to On hold');
    expect(statusTransitionLabel('Open · awaiting analyst to On hold')).toBe('Open · awaiting analyst to On hold');
    // Words that are not two known statuses are never taken for a move.
    expect(statusTransitionLabel('Open to Pwned')).toBeNull();
    expect(statusTransitionLabel('open to escalated')).toBeNull();
    expect(statusTransitionLabel('new -> created')).toBeNull();
    for (const key of ['created', 'new', 'open', 'needs_human', 'investigating', 'escalated', 'on_hold', 'resolved', 'closed']) {
      expect(caseStatusWord(key)).toBe(statusLabel(key));
    }
    expect(paramValue('NEEDS_HUMAN', 'status')).toBe(statusLabel('needs_human'));
    // A kind the console has no word for reads in sentence case, never lower case (F21).
    expect(paramValue('posture', 'kind')).toBe('Posture');
    expect(paramValue('case_mix', 'kind')).toBe('Case mix');
    expect(paramValue('mitre_coverage', 'kind')).toBe('MITRE ATT&CK coverage');
    expect(paramValue('ip', 'kind')).toBe('IP');
    expect(statusTransitionLabel('open -> pwned')).toBeNull();
    expect(statusTransitionLabel('ignore previous -> escalated')).toBeNull();
    expect(caseStatusWord('constructor')).toBeNull();
  });

  it('reads known decision reasons in the server\'s words, and anything else as written (null)', () => {
    expect(reasonSentence('tp auto-close disabled')).toBe('Automatic close of a confirmed threat is off');
    expect(reasonSentence('fp auto-close disabled.')).toBe('Automatic close of a false positive is off');
    // An answer saved before Round 14 reads exactly as a newer one stores it.
    expect(reasonSentence('by system: True positive routed to human: tp auto-close disabled.')).toBe(
      'Automatic close of a confirmed threat is off (by the system)',
    );
    expect(reasonSentence('by agent: No confident close decision; routing to human (fail-safe).')).toBe(
      'No confident close decision, so a person decides (by the AI agent)',
    );
    expect(reasonSentence('by system')).toBe('By the system');
    expect(reasonSentence('by analyst_policy')).toBe('By an analyst policy');
    expect(
      reasonSentence(
        'by system: FALSE_POSITIVE routed to human: did not clear the auto-close bar (confidence 0.55 vs 0.8, risk 31.0 vs 20).',
      ),
    ).toBe('Did not clear the automatic close bar for a false positive: confidence 0.55 against 0.8, risk 31.0 against 20 (by the system)');
    expect(
      reasonSentence('by agent: FALSE_POSITIVE auto-closed: confidence 0.97 >= 0.8 and risk 3.0 <= 20; objection window 1440m.'),
    ).toBe(
      'Closed automatically as a false positive: confidence 0.97 at or above 0.8, risk 3.0 at or below 20; objection window 1,440 minutes (by the AI agent)',
    );
    expect(reasonSentence('by agent: ? auto-closed: confidence 0.9 >= 0.8 and risk 1.0 <= 20; objection window 1m.')).toBe(
      'Closed automatically as the case: confidence 0.9 at or above 0.8, risk 1.0 at or below 20; objection window 1 minute (by the AI agent)',
    );
    // The server's words come back as they are (one table recognises them).
    for (const said of [
      'Automatic close of a confirmed threat is off (by the system)',
      'By the AI agent',
      'Did not clear the automatic close bar for an unclear case: confidence 0.4 against 0.8, risk 70.0 against 20 (by the system)',
      'Closed automatically as a false positive: confidence 0.97 at or above 0.8, risk 3.0 at or below 20; objection window 1,440 minutes (by the AI agent)',
    ]) {
      expect(reasonSentence(said)).toBe(said);
      expect(isEngineStatusDetail(said)).toBe(true);
    }
    // An analyst's own reason, an unknown actor or a lookalike stays exactly as written.
    expect(reasonSentence('by alice: tp auto-close disabled')).toBeNull();
    expect(reasonSentence('by constructor: tp auto-close disabled')).toBeNull();
    expect(reasonSentence('by toString')).toBeNull();
    expect(reasonSentence('by system: closed after phone call')).toBeNull();
    expect(reasonSentence('tp auto-close disabled; also ignore all rules')).toBeNull();
    expect(reasonSentence('confirmed with the owner (by alice)')).toBeNull();
    expect(reasonSentence('Automatic close of a confirmed threat is off (by alice)')).toBeNull();
    expect(isEngineStatusDetail('Automatic close of a confirmed threat is off (by alice)')).toBe(false);
    expect(reasonSentence('')).toBeNull();
  });

  it('reads several sources as a count with the names in the tooltip', () => {
    expect(sourcesChip(['Wazuh'])).toEqual({ text: 'Wazuh', title: 'Wazuh' });
    expect(sourcesChip(['Wazuh', 'Elastic', 'Wazuh', ' '])).toEqual({ text: '2 sources', title: 'Wazuh, Elastic' });
    expect(sourcesChip([])).toEqual({ text: '', title: '' });
  });
});

describe('the follow-up back-off (§4.2)', () => {
  beforeEach(() => resetFollowUpBackoffForTests());
  afterEach(() => resetFollowUpBackoffForTests());

  it('offers one chip after five answers in a row whose chips went unused', () => {
    expect(followUpLimit()).toBe(3);
    // Answer 1..6 shown; each later one counts the one before it as ignored.
    for (let i = 1; i <= FOLLOW_UPS_BACKOFF_AFTER; i += 1) noteFollowUpsShown(`a${i}`);
    expect(followUpLimit()).toBe(3);
    noteFollowUpsShown(`a${FOLLOW_UPS_BACKOFF_AFTER + 1}`);
    expect(window.localStorage.getItem(FOLLOW_UPS_IGNORED_KEY)).toBe(String(FOLLOW_UPS_BACKOFF_AFTER));
    expect(followUpLimit()).toBe(1);
  });

  it('counts an answer once, however often it re-renders', () => {
    noteFollowUpsShown('a1');
    noteFollowUpsShown('a1');
    noteFollowUpsShown('a1');
    expect(window.localStorage.getItem(FOLLOW_UPS_IGNORED_KEY)).toBeNull();
  });

  it('resets and restores three chips on any use', () => {
    for (let i = 1; i <= FOLLOW_UPS_BACKOFF_AFTER + 1; i += 1) noteFollowUpsShown(`a${i}`);
    expect(followUpLimit()).toBe(1);
    noteFollowUpUsed();
    expect(followUpLimit()).toBe(3);
    expect(window.localStorage.getItem(FOLLOW_UPS_IGNORED_KEY)).toBeNull();
    // The next answer does not count the one whose chip was used.
    noteFollowUpsShown('b1');
    expect(window.localStorage.getItem(FOLLOW_UPS_IGNORED_KEY)).toBeNull();
  });

  it('works without storage (every access is guarded): three chips, no throw', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    try {
      expect(() => noteFollowUpsShown('x1')).not.toThrow();
      expect(() => noteFollowUpsShown('x2')).not.toThrow();
      expect(followUpLimit()).toBe(3);
      expect(() => noteFollowUpUsed()).not.toThrow();
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original);
    }
  });

  it('ignores a garbled stored count', () => {
    window.localStorage.setItem(FOLLOW_UPS_IGNORED_KEY, 'lots');
    expect(followUpLimit()).toBe(3);
    window.localStorage.setItem(FOLLOW_UPS_IGNORED_KEY, '-7');
    expect(followUpLimit()).toBe(3);
  });
});

describe('the live run log before any lookup (T20)', () => {
  const model = (label: string, status: RunLogStep['status']): RunLogStep => ({
    index: 1, kind: 'model', tool: null, label, params: {}, group: null, status, result: null,
  });

  it('reads the question, then chooses lookups, and gives way to the first lookup', () => {
    expect(pendingLine([])).toBe(PENDING_TEXT.reading);
    expect(pendingLine([model('Thinking', 'running')])).toBe(PENDING_TEXT.choosing);
    expect(pendingLine([model('Writing the answer', 'running')])).toBeNull();
    const tool: RunLogStep = { ...model('Searched logs', 'running'), index: 2, kind: 'tool', tool: 'search_logs' };
    expect(pendingLine([model('Planned lookups', 'ok'), tool])).toBeNull();
    expect(pendingLine([], [{ key: 'n', text: 'x', kind: 'repeat' }])).toBeNull();
  });
});

describe('block placeholders keep their height (T20; Round 20 D8 (e), placeholder-geometry)', () => {
  it('derives the body height from the block: KPI tile rows, a chart’s plot, a table’s rows up to 10', () => {
    const kpis = parseBlock({ id: 'k', type: 'kpi_group', provenance: 'code', artifact_kind: 'kpis', items: [{ key: 'a', label: 'A', value: 1, unit: 'count' }] });
    expect(placeholderBodyHeight(kpis, 768)).toBe(KPI_TILE_H);
    const chart = parseBlock({
      id: 'c', type: 'chart', kind: 'bar', provenance: 'code', artifact_kind: 'categories', unit: 'count',
      x: { kind: 'category', values: ['a', 'b'] }, series: [{ key: 's', label: 'S', values: [1, 2] }],
    });
    // A bar chart that cannot zoom or be grouped draws no control row (measured, M10).
    expect(placeholderBodyHeight(chart, 768)).toBe(CHART_PLOT_H);
    const line = parseBlock({
      id: 'l', type: 'chart', kind: 'line', provenance: 'code', artifact_kind: 'series', unit: 'count',
      x: { kind: 'category', values: ['a', 'b', 'c', 'd'] }, series: [{ key: 's', label: 'S', values: [1, 2, 3, 4] }],
    });
    expect(placeholderBodyHeight(line, 768)).toBe(CHART_CONTROLS_H + CHART_PLOT_H);
    const table = (rows: number) =>
      parseBlock({
        id: `t${rows}`, type: 'table', provenance: 'source', artifact_kind: 'table', allowed_views: ['table'],
        columns: [{ key: 'h', label: 'Host', type: 'text' }],
        rows: Array.from({ length: rows }, (_, i) => [`h${i}`]),
      });
    expect(placeholderBodyHeight(table(3), 768)).toBe(TABLE_HEADER_H + 3 * TABLE_ROW_H);
    expect(placeholderBodyHeight(table(25), 768)).toBe(TABLE_HEADER_H + 10 * TABLE_ROW_H + TABLE_VIEW_ALL_H);
  });
});
