/**
 * The case Summary's pure rules (Round 17, `summary/model.ts`; Round 18): the AI summary's
 * lead, the last event at scoring (the first event plus the span recorded then, never a
 * `last_seen_millis` the Case does not carry), the Decision's words, the replaced close,
 * the case's history in order, which modules render and how wide (no hole at any width).
 * Ported from the Round 16 Brief's tests where the rule moved unchanged.
 */
import { describe, expect, it } from 'vitest';

import type { Case, CaseRationale } from '@/lib/types';

import {
  CLOSE_REPLACED_TEXT,
  SUMMARY_MODULE_ORDER,
  TIMELINE_MAX,
  autoCloseLine,
  decisionSummary,
  closingAnalyst,
  decisionTitle,
  lastSeenAtScoring,
  detectionLead,
  epochField,
  leadSentences,
  normalizeSentence,
  summaryModules,
  summarySpans,
  summaryTimeline,
  utcTime,
  windowWords,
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

describe('lastSeenAtScoring (Round 18: the Case carries no last-seen time)', () => {
  const scored = (first: string, spanSeconds: unknown, extra: Record<string, unknown> = {}) =>
    ({
      case_id: 'x',
      first_seen_millis: at(first),
      // The cluster's last-seen time never reaches the Case; a stray one is ignored.
      last_seen_millis: at('2030-01-01T00:00:00Z'),
      risk_breakdown: {
        volume: 1,
        velocity: 0,
        reputation: 0,
        diversity: 0,
        asset_criticality: 0,
        inputs: {
          event_count: 3,
          span_seconds: spanSeconds,
          effective_window_seconds: 120,
          rule_type_count: 1,
          reputation_input: 0,
          asset_value: 0,
          total_weight: 1,
          weights: { volume: 1, velocity: 0, reputation: 0, diversity: 0, asset_criticality: 0 },
        },
      },
      ...extra,
    }) as unknown as Case;

  it('is the first event plus the span recorded at scoring', () => {
    expect(lastSeenAtScoring(scored('2026-11-03T04:21:00Z', 120))).toBe(at('2026-11-03T04:23:00Z'));
    expect(lastSeenAtScoring(scored('2026-11-03T23:59:00Z', 120.4))).toBe(at('2026-11-04T00:01:00Z') + 400);
  });

  it('is null without a first event or a recorded span, never the stored last-seen field', () => {
    expect(lastSeenAtScoring({ case_id: 'x', first_seen_millis: at('2026-11-03T04:21:00Z') } as unknown as Case)).toBeNull();
    expect(lastSeenAtScoring(scored('2026-11-03T04:21:00Z', -5))).toBeNull();
    expect(lastSeenAtScoring(scored('2026-11-03T04:21:00Z', 'soon'))).toBeNull();
    expect(lastSeenAtScoring({ case_id: 'x' } as Case)).toBeNull();
  });
});

describe('detectionLead (Round 17 review: how the detection fired, never the rule or the entity)', () => {
  const lead = (trigger: Record<string, unknown> | undefined) =>
    detectionLead({ case_id: 'x', trigger_reason: trigger } as unknown as Case);

  it('reads the trigger fields in our own words', () => {
    const every = {
      rule_value: 'LP-ES-RISK-0099',
      mode: 'every',
      n: 1,
      window_seconds: 120,
      observed_count: 6,
      entity: 'ip:192.0.2.62',
      severity_min: 50,
      severity_max: 50,
      sentence: "'LP-ES-RISK-0099' event from ip 192.0.2.62 (rule configured to investigate every occurrence); severity 50\u201350",
    };
    // The source's own scale, said so, so it never reads as the case's severity band.
    expect(lead(every)).toBe('Every occurrence is investigated · source severity 50');
    expect(lead({ ...every, mode: 'threshold', n: 5, window_seconds: 300, severity_min: 50, severity_max: 75 })).toBe(
      'At least 5 events in 5 minutes · source severity 50 to 75',
    );
    expect(lead({ ...every, mode: 'never', severity_min: 0, severity_max: 0 })).toBe('Investigated on request');
    expect(lead({ ...every, mode: 'other', observed_count: 1 })).toBe('1 matching event · source severity 50');
    // Never the rule, the entity or the internal phrase.
    for (const mode of ['every', 'threshold', 'never']) {
      const text = lead({ ...every, mode, n: 5, window_seconds: 300 });
      expect(text).not.toMatch(/LP-ES-RISK|192\.0\.2\.62|rule configured/);
    }
  });

  it('never says investigated for a case built from event records (Round 19 EVR)', () => {
    const every = { mode: 'every', n: 1, window_seconds: 120, severity_min: 50, severity_max: 50 };
    const leadFor = (origin_role: string | null) =>
      detectionLead({ case_id: 'x', origin_role, trigger_reason: every } as unknown as Case);
    // A signal, not the rule's mode, sends an event cluster to an investigation.
    expect(leadFor('event')).toBe('Every occurrence is clustered · source severity 50');
    expect(leadFor('alert')).toBe('Every occurrence is investigated · source severity 50');
    expect(leadFor('mixed')).toBe('Every occurrence is investigated · source severity 50');
    expect(leadFor(null)).toBe('Every occurrence is investigated · source severity 50');
  });

  it("reads an older trigger's stored sentence, and nothing when none was recorded", () => {
    expect(lead({ sentence: '40 failed logins in 2 minutes from 203.0.113.9.' })).toBe('40 failed logins in 2 minutes from 203.0.113.9.');
    expect(lead({ sentence: "'r' event from ip 1.2.3.4; severity 75\u201375" })).toBe("'r' event from ip 1.2.3.4; severity 75");
    expect(lead(undefined)).toBe('');
    expect(lead({})).toBe('');
  });

  it('words a correlation window', () => {
    expect(windowWords(120)).toBe('2 minutes');
    expect(windowWords(60)).toBe('1 minute');
    expect(windowWords(90)).toBe('90 seconds');
    expect(windowWords(7200)).toBe('2 hours');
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
    // Round 17 review: the headline is the person's decision; what the code did before it
    // is the muted secondary line.
    expect(d.line).toBe('Closed by aryan.');
    expect(d.secondary).toBe('Before that: Sent to an analyst by the case policy. This verdict never closes automatically.');
    expect(d.autoClose).toBeNull();
    expect(d.authority).toBe('A person closed this case, not the case policy.');
  });

  it("names the person who resolved the case from a status change, or says an analyst", () => {
    const resolved = {
      case_id: 'c',
      verdict: 'TRUE_POSITIVE',
      status: 'resolved',
      decision_by: 'analyst',
      updated_at: '2026-10-09T11:00:00Z',
      status_history: [{ from_status: 'escalated', to_status: 'resolved', at: '2026-10-09T11:00:00Z', by: 'analyst' }],
      history: [
        { event: 'analyst_action', action: 'acknowledge', analyst: 'early', ts: '2026-10-09T10:00:00Z' },
        { event: 'analyst_action', action: 'set_status', analyst: 'farhan', ts: '2026-10-09T11:00:00Z' },
      ],
    } as unknown as Case;
    expect(closingAnalyst(resolved)).toBe('farhan');
    const d = decisionSummary(resolved, null, undefined);
    expect(d.line).toBe('Resolved by farhan.');
    expect(d.secondary).toBe('');
    expect(d.authority).toBe('A person resolved this case, not the case policy.');
    // No closing action recorded: the line still says who settled it, without a name.
    expect(decisionSummary({ case_id: 'c', status: 'closed', decision_by: 'analyst' } as Case, null, undefined).line).toBe(
      'Closed by an analyst.',
    );
  });

  it('never says the AI closed a case: an automatic close is the case policy\'s (#3)', () => {
    const d = decisionSummary(
      { case_id: 'c', verdict: 'FALSE_POSITIVE', status: 'closed', decision_by: 'agent', confidence: 0.97, risk_score: 8 } as Case,
      {
        decision_rationale:
          'verdict=FALSE_POSITIVE status=closed decision_by=agent risk=8.0 cost=0.01 confidence=0.97 auto_close_gate=cleared',
      } as unknown as CaseRationale,
      { enabled: true, min_confidence: 0.85, max_risk_score: 30 },
    );
    expect(d.kind).toBe('code');
    expect(d.line).toBe('Closed automatically by the case policy.');
    expect(`${d.line} ${d.secondary} ${d.autoClose} ${d.authority}`).not.toMatch(/\bAI\b|agent/i);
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
    expect(tl).toMatchObject({ hidden: 0, folds: [], multiDay: false });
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

  it("words a decision row as the Decision module does, one phrasing per fact (Round 17 review)", () => {
    const tl = summaryTimeline({
      case_id: 'c',
      history: [
        // decide() routed it to a person and apply() escalated it.
        { event: 'decision', status: 'needs_human', decision_by: 'system', escalate: true, rationale: 'True positive routed to human: tp auto-close disabled.', ts: '2026-11-03T08:11:00Z' },
        { event: 'decision', status: 'escalated', decision_by: 'system', ts: '2026-11-03T08:12:00Z' },
        { event: 'decision', status: 'closed', decision_by: 'agent', ts: '2026-11-03T08:13:00Z' },
      ],
    } as unknown as Case);
    expect(tl.rows.map((r) => r.title)).toEqual([
      'Sent to an analyst by the case policy',
      'Sent to an analyst by the case policy',
      'Closed automatically by the case policy',
    ]);
    // The Decision line and the decision row say the same thing.
    const d = decisionSummary(
      { case_id: 'c', status: 'escalated', verdict: 'TRUE_POSITIVE', decision_by: 'system' } as Case,
      { decision_rationale: 'True positive routed to human: tp auto-close disabled.' } as unknown as CaseRationale,
      undefined,
    );
    expect(d.line.startsWith(`${tl.rows[0].title}.`)).toBe(true);
    expect(tl.rows.map((r) => r.title).join(' ')).not.toMatch(/Escalated automatically|\bAI\b/);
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
    expect(tl.folds).toEqual([{ after: 2, count: 4 }]);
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
    // The folded rows (08:11 and 08:12) come after the person's 08:10 close: the marker
    // sits after the person row, never before it (Round 17 review).
    expect(tl.folds).toEqual([{ after: 3, count: 2 }]);
  });

  it('puts each run of folded rows where it happened, and shows a lone folded row instead of a marker', () => {
    const row = (min: number) => ({ event: 'decision', status: 'needs_human', decision_by: 'system', ts: `2026-11-03T08:${min}:00Z` });
    const person = { event: 'analyst_action', action: 'acknowledge', analyst: 'lee', ts: '2026-11-03T08:14:00Z' };
    // Two before the person row and two after: one marker before it, and the lone row
    // after it shown, so the list reads in time order.
    const tl = summaryTimeline({ ...base, history: [row(10), row(12), person, row(16), row(18)] } as unknown as Case);
    expect(tl.rows.map((r) => r.ms)).toEqual([
      at('2026-11-03T08:05:00Z'),
      at('2026-11-03T08:08:00Z'),
      at('2026-11-03T08:14:00Z'),
      at('2026-11-03T08:16:00Z'),
      at('2026-11-03T08:18:00Z'),
    ]);
    expect(tl.folds).toEqual([{ after: 2, count: 2 }]);
    expect(tl.rows).toHaveLength(TIMELINE_MAX);
    // A folded row's time always lies between the shown rows around its marker.
    const t = summaryTimeline({ ...base, history: [row(10), person, row(16), row(17), row(18)] } as unknown as Case);
    for (const fold of t.folds) {
      const before = t.rows[fold.after - 1].ms as number;
      const after = t.rows[fold.after]?.ms ?? Number.POSITIVE_INFINITY;
      expect(before).toBeLessThan(after);
    }
    expect(t.folds.reduce((n, f) => n + f.count, 0)).toBe(t.hidden);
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

describe('summaryModules and summarySpans (Round 18)', () => {
  const all = { response: true, attackChain: 'compact' as const, activity: true, scope: true, related: true };

  it('keeps one fixed order and always renders the Situation band and the AI summary', () => {
    expect(summaryModules(all)).toEqual([...SUMMARY_MODULE_ORDER]);
    expect(SUMMARY_MODULE_ORDER).toEqual(['situation', 'ai-summary', 'response', 'attack-chain', 'activity', 'scope', 'related']);
    expect(summaryModules({ response: false, attackChain: 'none', activity: false, scope: false, related: false })).toEqual([
      'situation',
      'ai-summary',
    ]);
  });

  /** The span a module takes at `cols` columns, and whether it spans two rows. */
  function spanOf(spans: Partial<Record<SummaryModuleId, string>>, id: SummaryModuleId, cols: 1 | 2 | 3): { w: number; tall: boolean } {
    const cls = (spans[id] || '').split(' ');
    let w = 1;
    if (cols >= 2) for (const c of cls) if (c.startsWith('@[36rem]/summary:col-span-')) w = Number(c.split('-').pop());
    if (cols === 3) for (const c of cls) if (c.startsWith('@[64rem]/summary:col-span-')) w = Number(c.split('-').pop());
    return { w: Math.min(w, cols), tall: cols === 3 && cls.includes('@[64rem]/summary:row-span-2') };
  }

  /** Place the modules on a `cols`-column grid as CSS auto-placement does; return the holes. */
  function holes(modules: SummaryModuleId[], chain: 'none' | 'compact' | 'full', cols: 1 | 2 | 3): number {
    const spans = summarySpans(modules, chain);
    const grid: boolean[][] = [];
    const free = (r: number, c: number) => !(grid[r]?.[c] ?? false);
    let cursorR = 0;
    let cursorC = 0;
    for (const id of modules) {
      const { w, tall } = spanOf(spans, id, cols);
      const h = tall ? 2 : 1;
      for (;;) {
        if (cursorC + w > cols) {
          cursorR += 1;
          cursorC = 0;
        }
        let fits = true;
        for (let r = cursorR; r < cursorR + h; r += 1) for (let c = cursorC; c < cursorC + w; c += 1) if (!free(r, c)) fits = false;
        if (fits) break;
        cursorC += 1;
      }
      for (let r = cursorR; r < cursorR + h; r += 1) {
        grid[r] = grid[r] ?? [];
        for (let c = cursorC; c < cursorC + w; c += 1) grid[r][c] = true;
      }
      cursorC += w;
    }
    let empty = 0;
    for (const row of grid) for (let c = 0; c < cols; c += 1) if (!row?.[c]) empty += 1;
    return empty;
  }

  it('leaves no empty cell in any absence, at one, two and three columns', () => {
    for (let mask = 0; mask < 16; mask += 1) {
      for (const chain of ['none', 'compact', 'full'] as const) {
        const input = {
          response: Boolean(mask & 1),
          attackChain: chain,
          activity: Boolean(mask & 2),
          scope: Boolean(mask & 4),
          related: Boolean(mask & 8),
        };
        const modules = summaryModules(input);
        for (const cols of [1, 2, 3] as const) {
          expect(holes(modules, chain, cols), `${JSON.stringify(input)} at ${cols} columns`).toBe(0);
        }
      }
    }
  });

  it('puts the Response beside the AI summary, the Attack chain across the row, and the Activity beside the Scope', () => {
    const spans = summarySpans(summaryModules(all));
    expect(spans.situation).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-3');
    expect(spans['ai-summary']).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-2');
    expect(spans.response).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-1');
    // The chain's strip is the kill chain's rail across the pane, in both forms.
    expect(spans['attack-chain']).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-3');
    expect(spans.activity).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-2');
    // A Scope that draws its flow takes the row at two columns, and sits beside the
    // Activity at three; the Related cases take the row.
    expect(spans.scope).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-1');
    expect(spans.related).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-3');
    expect(Object.values(spans).join(' ')).not.toContain('row-span');
  });

  it('gives the hero the row without a runbook, and a lone Scope the row', () => {
    const spans = summarySpans(summaryModules({ ...all, response: false, attackChain: 'full' }));
    expect(spans['ai-summary']).toContain('@[64rem]/summary:col-span-3');
    expect(spans['attack-chain']).toContain('@[64rem]/summary:col-span-3');
    expect(spans.activity).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-2');
    expect(spans.scope).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-1');
    const noActivity = summarySpans(summaryModules({ ...all, activity: false, related: false }));
    expect(noActivity.scope).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-3');
  });

  it('pairs a short Scope (no events read) with the Related cases and gives the Activity the row', () => {
    const spans = summarySpans(summaryModules(all), { scopeShort: true });
    expect(spans.activity).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-3');
    // At two columns too, the short Scope sits beside the Related cases.
    expect(spans.scope).toBe('@[64rem]/summary:col-span-1');
    expect(spans.related).toBe('@[64rem]/summary:col-span-2');
    // Without the Related cases, the short Scope takes the row on its own.
    const alone = summarySpans(summaryModules({ ...all, related: false }), { scopeShort: true });
    expect(alone.scope).toBe('@[36rem]/summary:col-span-2 @[64rem]/summary:col-span-3');
  });
});
