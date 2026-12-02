/**
 * The case Summary's pure rules (Round 17, `summary/model.ts`): the AI summary's lead, the
 * Detection rows, the Decision's words, the replaced close, the short Timeline, which
 * modules render and how wide. Ported from the Round 16 Brief's tests where the rule moved
 * unchanged (the lead, the auto-close reading, the decision title).
 */
import { describe, expect, it } from 'vitest';

import type { Case, CaseRationale } from '@/lib/types';

import {
  CLOSE_REPLACED_TEXT,
  SUMMARY_MODULE_ORDER,
  TIMELINE_MAX,
  autoCloseLine,
  decisionSummary,
  decisionTitle,
  detectionFacts,
  epochField,
  leadSentences,
  normalizeSentence,
  summaryModules,
  summarySpans,
  summaryTimeline,
  utcTime,
  type SummaryModuleId,
} from '../model';

const at = (iso: string) => Date.parse(iso);

describe('leadSentences', () => {
  it('keeps at most three sentences and never splits a number', () => {
    expect(leadSentences('One. Two! Three? Four.')).toBe('One. Two! Three?');
    expect(leadSentences('Risk rose to 62.5 points. Then it fell.')).toBe('Risk rose to 62.5 points. Then it fell.');
    expect(leadSentences('Seen from 10.0.0.5 twice. Then quiet.')).toBe('Seen from 10.0.0.5 twice. Then quiet.');
    expect(leadSentences('No terminal punctuation')).toBe('No terminal punctuation');
    expect(leadSentences('')).toBe('');
    expect(leadSentences(null)).toBe('');
  });

  it('compares sentences ignoring case, spacing and the end mark', () => {
    expect(normalizeSentence('  Escalate   now. ')).toBe(normalizeSentence('escalate now'));
  });
});

describe('time helpers', () => {
  it('reads epoch millis and ISO strings, and nothing else', () => {
    expect(epochField(1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(epochField('2026-11-03T04:21:00Z')).toBe(at('2026-11-03T04:21:00Z'));
    for (const bad of [0, -1, Number.NaN, '', 'not a date', null, undefined, {}]) expect(epochField(bad)).toBeNull();
    expect(utcTime(at('2026-11-03T04:21:00Z'), false)).toBe('04:21 UTC');
    expect(utcTime(at('2026-11-03T04:21:00Z'), true)).toBe('2026-11-03 04:21 UTC');
  });
});

describe('detectionFacts (orchestrator D1: entity and events, no rule or source rows)', () => {
  it('names the entity with its type and scope words, as Evidence does', () => {
    const facts = (type: string, value: string) => detectionFacts({ case_id: 'x', entity: { type, value } } as unknown as Case).entity;
    expect(facts('user', 'pnair')).toEqual({ type: 'user', typeLabel: 'User', value: 'pnair', scope: 'Internal' });
    expect(facts('ip', '10.0.0.5')?.scope).toBe('Internal');
    expect(facts('ip', '192.168.1.4')?.scope).toBe('Internal');
    expect(facts('ip', '203.0.113.9')?.scope).toBe('External');
    expect(facts('host', 'web-01')?.scope).toBe('Internal');
    expect(facts('domain', 'example.test')?.scope).toBeNull();
    expect(detectionFacts({ case_id: 'x' } as Case).entity).toBeNull();
    expect(detectionFacts({ case_id: 'x', entity: { type: 'ip', value: '   ' } } as unknown as Case).entity).toBeNull();
  });

  it('counts the events as the inspector does and spans the two recorded times', () => {
    const facts = detectionFacts({
      case_id: 'x',
      member_event_keys: ['a', 'b', 'c'],
      first_seen_millis: at('2026-11-03T04:21:00Z'),
      last_seen_millis: at('2026-11-03T04:23:00Z'),
    } as unknown as Case);
    expect(facts.events).toEqual({ count: 3, countText: '3 events', span: '04:21 to 04:23 UTC' });
    // Two days: each time carries its date.
    expect(
      detectionFacts({
        case_id: 'x',
        member_event_ids: ['a'],
        first_seen_millis: at('2026-11-03T23:59:00Z'),
        last_seen_millis: at('2026-11-04T00:01:00Z'),
      } as unknown as Case).events,
    ).toEqual({ count: 1, countText: '1 event', span: '2026-11-03 23:59 to 2026-11-04 00:01 UTC' });
    // One time recorded: "first seen".
    expect(detectionFacts({ case_id: 'x', first_seen_millis: at('2026-11-03T04:21:00Z') } as unknown as Case).events).toEqual({
      count: 0,
      countText: '',
      span: 'first seen 04:21 UTC',
    });
    // An empty key list falls back to the ids (the inspector's rule).
    expect(detectionFacts({ case_id: 'x', member_event_keys: [], member_event_ids: ['a', 'b'] } as unknown as Case).events?.count).toBe(2);
    expect(detectionFacts({ case_id: 'x' } as Case).events).toBeNull();
  });
});

describe('the Decision words (moved from the Round 16 Decision lane)', () => {
  const open = (over: Partial<Case>) => ({ case_id: 'c', status: 'needs_human', decision_by: 'system', ...over }) as Case;

  it('evaluates a verdict against its own auto-close entry (B27)', () => {
    const fp = open({ verdict: 'FALSE_POSITIVE', confidence: 0.87, risk_score: 12 });
    expect(autoCloseLine({ enabled: true, min_confidence: 0.85, max_risk_score: 30 }, fp)).toBe(
      'Eligible for auto-close: confidence is at or above the 0.85 bar and risk is within the policy ceiling.',
    );
    expect(autoCloseLine({ enabled: true, min_confidence: 0.85, max_risk_score: 10 }, fp)).toBe(
      'Above the confidence bar, but risk exceeds the auto-close ceiling, so it is held for a human.',
    );
    expect(autoCloseLine({ enabled: true, min_confidence: 0.9 }, fp)).toBe(
      'Below the 0.90 auto-close confidence bar, so it is held for a human.',
    );
    expect(autoCloseLine({ enabled: false }, fp)).toBe('False-positive auto-close is off, so a person decides.');
    const tp = open({ verdict: 'TRUE_POSITIVE', confidence: 0.99, risk_score: 10 });
    expect(autoCloseLine({ enabled: false }, tp)).toBe('True-positive auto-close is off, so a person decides.');
    const nh = open({ verdict: 'NEEDS_HUMAN', confidence: 0.99, risk_score: 1 });
    expect(autoCloseLine({ enabled: true, min_confidence: 0.1 }, nh)).toBe('Needs human review verdicts never auto-close. A person decides.');
    expect(autoCloseLine(undefined, nh)).toBe('Needs human review verdicts never auto-close. A person decides.');
  });

  it('says nothing for a person close, an unassessed case or an unknown policy', () => {
    expect(autoCloseLine({ enabled: true, min_confidence: 0.85 }, open({ verdict: 'FALSE_POSITIVE', decision_by: 'analyst', status: 'closed' }))).toBeNull();
    expect(autoCloseLine({ enabled: true, min_confidence: 0.85 }, open({ verdict: undefined }))).toBeNull();
    expect(autoCloseLine(undefined, open({ verdict: 'FALSE_POSITIVE' }))).toBeNull();
  });

  it('names the module "Decision", and "Analyst policy" for a declared-benign close', () => {
    expect(decisionTitle(open({ verdict: 'TRUE_POSITIVE' }))).toBe('Decision');
    expect(decisionTitle(open({ status: 'closed', decision_by: 'analyst' }))).toBe('Decision');
    expect(
      decisionTitle({ case_id: 'c', status: 'closed', decision_by: 'analyst_policy', disposition: 'benign' } as unknown as Case),
    ).toBe('Analyst policy');
  });

  it("words the code's record, says the authority once and tags the code", () => {
    const d = decisionSummary(
      open({ verdict: 'NEEDS_HUMAN' }),
      { decision_rationale: 'No confident close decision; routing to human (fail-safe).' } as unknown as CaseRationale,
      { enabled: true, min_confidence: 0.85 },
    );
    expect(d).toMatchObject({
      decidedBy: 'code',
      kind: 'code',
      title: 'Decision',
      line: 'Sent to an analyst by the case policy.',
      autoClose: 'Needs human review verdicts never auto-close. A person decides.',
      authority: 'Made by code against the auto-close policy, never by the model.',
    });
  });

  it("reads a person's close as the analyst's, with the policy's record before it", () => {
    const d = decisionSummary(
      {
        case_id: 'c',
        verdict: 'NEEDS_HUMAN',
        status: 'closed',
        decision_by: 'analyst',
        history: [{ event: 'analyst_action', action: 'close', analyst: 'aryan', ts: '2026-10-09T10:00:00Z' }],
      } as unknown as Case,
      { decision_rationale: 'No confident close decision; routing to human (fail-safe).' } as unknown as CaseRationale,
      undefined,
    );
    expect(d.decidedBy).toBe('analyst');
    expect(d.kind).toBe('analyst');
    expect(d.line).toBe('Before the analyst: Sent to an analyst by the case policy. This verdict never closes automatically.');
    expect(d.autoClose).toBeNull();
    expect(d.authority).toMatch(/^Closed by an analyst/);
    expect(`${d.line} ${d.authority}`).not.toContain('aryan');
  });

  it('says a case nobody decided yet is waiting for the code', () => {
    const d = decisionSummary({ case_id: 'c', status: 'new' } as Case, null, undefined);
    expect(d).toMatchObject({ decidedBy: 'none', kind: 'code', authority: '', autoClose: null });
    expect(d.line).toBe("No decision yet. The code decides after the AI's verdict.");
  });
});

describe('summaryTimeline', () => {
  const base = {
    case_id: 'c',
    status: 'needs_human',
    first_seen_millis: at('2026-11-03T08:05:00Z'),
    created_at: '2026-11-03T08:08:00Z',
  };

  it('leads with the first event and the case opening, then the history oldest first', () => {
    const tl = summaryTimeline({
      ...base,
      history: [
        { event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-11-03T08:09:00Z' },
        { event: 'analyst_action', action: 'acknowledge', analyst: 'lee', ts: '2026-11-03T08:20:00Z' },
      ],
    } as unknown as Case);
    expect(tl.rows.map((r) => r.key.replace(/^\d+-/, ''))).toEqual(['first-event', 'case-opened', 'decision', 'analyst_action']);
    expect(tl.rows[0]).toMatchObject({ title: 'First event', kind: 'source' });
    expect(tl.rows[1]).toMatchObject({ title: 'Case opened', kind: 'code' });
    expect(tl.rows[3]).toMatchObject({ kind: 'analyst', who: 'lee' });
    expect(tl).toMatchObject({ hidden: 0, hiddenAfter: null, multiDay: false });
  });

  it('keeps the append order of the history, never re-sorting by time', () => {
    const tl = summaryTimeline({
      case_id: 'c',
      history: [
        { event: 'analyst_action', action: 'acknowledge', analyst: 'late', ts: '2026-11-03T09:00:00Z' },
        { event: 'analyst_action', action: 'assign', analyst: 'early', ts: '2026-11-03T08:00:00Z', assignee: 'x' },
      ],
    } as unknown as Case);
    expect(tl.rows.map((r) => r.who)).toEqual(['late', 'early']);
  });

  it('tags a decision as the code whatever ran before it, and arriving events as the source (#3)', () => {
    const tl = summaryTimeline({
      case_id: 'c',
      history: [
        { event: 'attach', added_events: 2, ts: '2026-11-03T08:10:00Z' },
        { event: 'decision', status: 'escalated', decision_by: 'agent', ts: '2026-11-03T08:11:00Z' },
      ],
    } as unknown as Case);
    expect(tl.rows.map((r) => r.kind)).toEqual(['source', 'code']);
  });

  it('folds consecutive arriving events into one row with their sum', () => {
    const tl = summaryTimeline({
      case_id: 'c',
      history: [
        { event: 'attach', added_events: 2, ts: '2026-11-03T08:10:00Z' },
        { event: 'attach', added_events: 3, ts: '2026-11-03T08:12:00Z' },
        { event: 'attach', added_events: 1, ts: '2026-11-03T08:14:00Z' },
        { event: 'decision', status: 'escalated', decision_by: 'system', ts: '2026-11-03T08:15:00Z' },
        { event: 'attach', added_events: 4, ts: '2026-11-03T08:16:00Z' },
      ],
    } as unknown as Case);
    expect(tl.rows.map((r) => r.title)).toEqual([
      '6 new events attached',
      expect.any(String),
      expect.stringMatching(/^4 new events attached$|^4 new event/),
    ]);
    // The folded row carries the newest time of its run.
    expect(tl.rows[0].ms).toBe(at('2026-11-03T08:14:00Z'));
  });

  it(`shows at most ${TIMELINE_MAX} rows: the first two, the newest two, and how many it folded`, () => {
    const history = Array.from({ length: 6 }, (_, i) => ({
      event: 'decision',
      status: 'needs_human',
      decision_by: 'system',
      ts: `2026-11-03T08:${String(10 + i).padStart(2, '0')}:00Z`,
    }));
    const tl = summaryTimeline({ ...base, history } as unknown as Case);
    expect(tl.rows).toHaveLength(4);
    expect(tl.rows.slice(0, 2).map((r) => r.title)).toEqual(['First event', 'Case opened']);
    expect(tl.hidden).toBe(4);
    expect(tl.hiddenAfter).toBe(2);
    expect(tl.rows[3].ms).toBe(at('2026-11-03T08:15:00Z'));
  });

  it('always keeps the newest person row, with the replaced-close sentence', () => {
    const history = [
      { event: 'analyst_action', action: 'close', analyst: 'Admin', ts: '2026-11-03T08:10:00Z', classified_disposition: 'benign' },
      { event: 'attach', added_events: 1, ts: '2026-11-03T08:11:00Z' },
      { event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-11-03T08:12:00Z' },
      { event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-11-03T08:13:00Z' },
    ];
    const tl = summaryTimeline({ ...base, history } as unknown as Case);
    expect(tl.rows).toHaveLength(4);
    const person = tl.rows.find((r) => r.kind === 'analyst');
    expect(person).toMatchObject({ who: 'Admin', note: CLOSE_REPLACED_TEXT });
    expect(tl.rows[3].ms).toBe(at('2026-11-03T08:13:00Z'));
    expect(tl.hidden).toBe(2);
  });

  it('marks a case that spans UTC days', () => {
    const tl = summaryTimeline({
      case_id: 'c',
      first_seen_millis: at('2026-11-03T23:58:00Z'),
      created_at: '2026-11-04T00:02:00Z',
    } as unknown as Case);
    expect(tl.multiDay).toBe(true);
    expect(summaryTimeline({ case_id: 'c' } as Case).rows).toEqual([]);
  });
});

describe('summaryModules and summarySpans', () => {
  const all = { nextStep: true, detection: true, context: true, timeline: true };

  it('keeps one fixed order and always renders the AI summary and the Decision', () => {
    expect(summaryModules(all)).toEqual([...SUMMARY_MODULE_ORDER]);
    expect(summaryModules({ nextStep: false, detection: false, context: false, timeline: false })).toEqual(['ai-summary', 'decision']);
  });

  /** Lay the modules on an n-column grid and return each row's filled cell count. */
  function rows(modules: SummaryModuleId[], cols: 2 | 3): number[] {
    const spans = summarySpans(modules);
    const span = (id: SummaryModuleId) => {
      const cls = (spans[id] || '').split(' ');
      const prefix = cols === 2 ? '@[36rem]/summary:' : '@[64rem]/summary:';
      let n = 1;
      // A narrower query applies at a wider pane too, unless the wider one overrides it.
      for (const c of cls) if (c.startsWith('@[36rem]/summary:col-span-')) n = Number(c.split('-').pop());
      if (cols === 3) for (const c of cls) if (c.startsWith(`${prefix}col-span-`)) n = Number(c.split('-').pop());
      return Math.min(n, cols);
    };
    const out: number[] = [];
    let row = 0;
    for (const id of modules) {
      const w = span(id);
      if (row + w > cols) {
        out.push(row);
        row = 0;
      }
      row += w;
      if (row === cols) {
        out.push(row);
        row = 0;
      }
    }
    if (row) out.push(row);
    return out;
  }

  it('leaves no empty cell in any absence, at two and at three columns', () => {
    const flags = ['nextStep', 'detection', 'context', 'timeline'] as const;
    for (let mask = 0; mask < 16; mask += 1) {
      const input = Object.fromEntries(flags.map((f, i) => [f, Boolean(mask & (1 << i))])) as typeof all;
      const modules = summaryModules(input);
      for (const cols of [2, 3] as const) {
        expect(rows(modules, cols).every((filled) => filled === cols), `${JSON.stringify(input)} at ${cols} columns`).toBe(true);
      }
    }
  });

  it('gives the AI summary and the Next step the whole row', () => {
    const spans = summarySpans(summaryModules(all));
    for (const id of ['ai-summary', 'next-step'] as const) {
      expect(spans[id]).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-3');
    }
    // Four cards: two rows of two; at three columns the Timeline takes the second row.
    expect(spans.decision).toBe('');
    expect(spans.timeline).toBe('@[64rem]/summary:col-span-3');
  });
});
