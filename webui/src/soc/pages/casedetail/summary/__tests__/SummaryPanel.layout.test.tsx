/**
 * The case Summary's layout (Round 17, spec §4.2 and critique 8 and 18).
 *
 *   - The grid follows the case pane through `@container/summary`, never the viewport:
 *     one column, two from a 36rem pane, three from 64rem.
 *   - DOM order is the fixed module order; at two columns the AI summary and the Next step
 *     take the whole row; at three the Next step sits beside the hero and no other module
 *     spans a whole wide band; no absence leaves a hole.
 *   - Module titles are `h3`; the modules are the design system's Panel, never a Card.
 *   - Every number on the Summary is either a raw count, a recorded time, an id or quoted
 *     data (`data-summary-value`), or sits inside an explain trigger.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';
import { render as testingRender, screen } from '@testing-library/react';
import type { ComponentProps, ReactElement } from 'react';
import { TooltipProvider } from '@/ui/tooltip';

import type { Case, CaseRationale } from '@/lib/types';
import type { RunbookRun } from '@/lib/types-runbooks';

import { SummaryPanel } from '../SummaryPanel';

function render(ui: ReactElement) {
  return testingRender(<TooltipProvider>{ui}</TooltipProvider>);
}

const FULL = {
  case_id: 'c1',
  status: 'open',
  verdict: 'FALSE_POSITIVE',
  decision_by: 'system',
  confidence: 0.6,
  risk_score: 22.5,
  recommended_action: 'Confirm 2 sign-ins with the user.',
  member_event_keys: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6'],
  entity: { type: 'ip', value: '203.0.113.9' },
  trigger_reason: { sentence: '40 failed logins in 2 minutes from 203.0.113.9.' },
  first_seen_millis: Date.parse('2026-11-03T08:05:00Z'),
  last_seen_millis: Date.parse('2026-11-03T08:09:00Z'),
  created_at: '2026-11-03T08:08:00Z',
  related_case_ids: ['c2', 'c3'],
  automation_actions: [{ action: 'tag', detail: 'tag=vpn', rule_id: 'r1' }],
  history: [
    { event: 'attach', added_events: 3, ts: '2026-11-03T08:08:30Z' },
    { event: 'decision', status: 'needs_human', decision_by: 'system', ts: '2026-11-03T08:09:00Z' },
    { event: 'analyst_action', action: 'acknowledge', analyst: 'lee', ts: '2026-11-03T08:20:00Z' },
  ],
} as unknown as Case;

const RATIONALE = {
  case_id: 'c1',
  reasoning: 'Six sign-in failures in 4 minutes, then nothing for 2 hours.',
  decision_rationale: 'No confident close decision; routing to human (fail-safe).',
} as unknown as CaseRationale;

const RUN = {
  run_id: 'run-1',
  status: 'active',
  title: 'Account compromise v2',
  version: 3,
  attached_at: '2026-11-01T09:00:00Z',
  snapshot: {
    steps: [
      { id: 's1', phase: 'triage', title: 'Confirm the sign-in', kind: 'check', required: true },
      { id: 's2', phase: 'investigate', title: 'Check the 2 IPs', kind: 'lookup', required: true },
    ],
  },
  steps: { s1: { status: 'done' } },
} as unknown as RunbookRun;

const MITRE = {
  techniques: [
    { id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] },
    { id: 'T1078', name: 'Valid Accounts', tactics: ['Defense Evasion', 'Persistence'] },
  ],
  total: 7,
};

function renderSummary(c: Case = FULL, extra: Partial<ComponentProps<typeof SummaryPanel>> = {}) {
  return render(
    <SummaryPanel
      c={c}
      rationale={RATIONALE}
      onOpenTab={vi.fn()}
      onOpenSection={vi.fn()}
      runbookRun={RUN}
      onOpenRunbook={vi.fn()}
      policy={{ enabled: true, min_confidence: 0.85, max_risk_score: 30 }}
      triageMitre={MITRE}
      onOpenDecisionRecord={vi.fn()}
      onOpenBuildStory={vi.fn()}
      {...extra}
    />,
  );
}

const moduleIds = () =>
  Array.from(document.querySelectorAll('[data-summary-module]')).map((m) => m.getAttribute('data-summary-module'));
const classOf = (id: string) => (document.querySelector(`[data-summary-module="${id}"]`) as HTMLElement).className;

describe('the Summary grid', () => {
  it('follows the case pane: one column, two from 36rem, three from 64rem', () => {
    renderSummary();
    expect(screen.getByTestId('case-tab-first')).toHaveClass('@container/summary');
    const grid = screen.getByTestId('summary-grid');
    expect(grid).toHaveClass('grid', 'grid-cols-1', 'gap-4', '@[36rem]/summary:grid-cols-2', '@[64rem]/summary:grid-cols-3', '@[64rem]/summary:gap-5');
    // Never the viewport.
    expect(grid.className).not.toMatch(/(^|\s)(sm|md|lg|xl|2xl):/);
  });

  it('renders the modules in the fixed order, the Next step beside the hero at three columns', () => {
    renderSummary();
    expect(moduleIds()).toEqual(['ai-summary', 'next-step', 'decision', 'detection', 'context', 'timeline']);
    // Two columns: the hero and the Next step each take the row. Three: the hero takes two
    // columns and the Next step the third, as the right-hand widget of an incident overview.
    for (const id of ['ai-summary', 'next-step']) expect(classOf(id)).toContain('@[36rem]/summary:col-span-2');
    expect(classOf('ai-summary')).not.toContain('@[64rem]/summary:col-span-3');
    expect(classOf('next-step')).toContain('@[64rem]/summary:col-span-1');
    // Four cards: two rows of two at two columns; at three no card spans the whole row.
    expect(classOf('decision')).not.toContain('col-span');
    expect(classOf('detection')).toContain('@[64rem]/summary:col-span-2');
    expect(classOf('context')).toContain('@[64rem]/summary:col-span-2');
    expect(classOf('timeline')).not.toContain('col-span');
  });

  it('gives the hero the whole row when there is no Next step', () => {
    renderSummary(FULL, { runbookRun: null });
    expect(classOf('ai-summary')).toContain('@[64rem]/summary:col-span-3');
  });

  it('closes the hole a missing Context leaves', () => {
    renderSummary(FULL, { triageMitre: null, c: { ...FULL, related_case_ids: [] } as unknown as Case });
    expect(moduleIds()).toEqual(['ai-summary', 'next-step', 'decision', 'detection', 'timeline']);
    // Three cards: the Timeline fills the second row at two columns and keeps one cell at three.
    expect(classOf('timeline')).toContain('@[36rem]/summary:col-span-2');
    expect(classOf('timeline')).toContain('@[64rem]/summary:col-span-1');
  });

  it('closes the hole a missing Detection leaves', () => {
    const noDetection = {
      ...FULL,
      entity: undefined,
      trigger_reason: undefined,
      member_event_keys: [],
      first_seen_millis: undefined,
      last_seen_millis: undefined,
    } as unknown as Case;
    renderSummary(noDetection);
    expect(moduleIds()).toEqual(['ai-summary', 'next-step', 'decision', 'context', 'timeline']);
    expect(classOf('timeline')).toContain('@[36rem]/summary:col-span-2');
    expect(classOf('timeline')).toContain('@[64rem]/summary:col-span-1');
  });

  it('lets the Decision take the whole row when it is the only card', () => {
    renderSummary({ case_id: 'c9', status: 'new' } as Case, { runbookRun: null, triageMitre: null, rationale: null });
    expect(moduleIds()).toEqual(['ai-summary', 'decision']);
    expect(classOf('decision')).toContain('@[36rem]/summary:col-span-2');
    expect(classOf('decision')).toContain('@[64rem]/summary:col-span-3');
  });

  it('titles every module with an h3 on the panel surface', () => {
    renderSummary();
    for (const module of document.querySelectorAll('[data-summary-module]')) {
      expect(module.tagName).toBe('SECTION');
      expect(module).toHaveClass('surface-panel');
      expect(module.querySelector('h3')).not.toBeNull();
      expect(module.querySelector('h2, h4')).toBeNull();
    }
  });
});

describe('the Summary source', () => {
  const DIR = path.resolve(process.cwd(), 'src/soc/pages/casedetail/summary');
  const files = readdirSync(DIR).filter((name) => /\.tsx?$/.test(name));

  it('imports no Card: modules are panels, and nothing nests a card in one', () => {
    expect(files.length).toBeGreaterThan(5);
    for (const name of files) {
      const text = readFileSync(path.join(DIR, name), 'utf8');
      expect(text, name).not.toMatch(/from '@\/ui\/card'/);
      expect(text, name).not.toMatch(/<Card\b/);
    }
  });
});

describe('numbers on the Summary', () => {
  /** The values a reader takes as they are: a raw count, a recorded time, an id or quoted data. */
  const AS_RECORDED = new Set(['count', 'time', 'id', 'quoted']);

  it('are raw counts, recorded times, ids or quoted data, or sit inside an explain trigger', () => {
    renderSummary();
    const root = screen.getByTestId('case-tab-first');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const loose: string[] = [];
    let checked = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      if (!/\d/.test(text)) continue;
      checked += 1;
      const el = node.parentElement as HTMLElement;
      const recorded = el.closest('[data-summary-value]');
      if (recorded && AS_RECORDED.has(recorded.getAttribute('data-summary-value') ?? '')) continue;
      if (el.closest('[data-explain-trigger]')) continue;
      loose.push(text.trim());
    }
    expect(checked).toBeGreaterThan(8);
    expect(loose).toEqual([]);
  });

  it('puts the auto-close reading, with its policy bar, inside the decision explainer', () => {
    renderSummary();
    const reading = screen.getByTestId('decision-auto-close');
    expect(reading).toHaveTextContent('Below the 0.85 auto-close confidence bar, so it is held for a human.');
    expect(reading.closest('[data-explain-trigger]')).not.toBeNull();
    expect(screen.getByTestId('decision-line').closest('[data-explain-trigger]')).toBe(reading.closest('[data-explain-trigger]'));
  });
});
