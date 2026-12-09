/**
 * The case Summary's layout (Round 17; Round 18, the visual Summary spec §3 and §9).
 *
 *   - The grid follows the case pane through `@container/summary`, never the viewport:
 *     one column, two from a 36rem pane, three from 64rem.
 *   - DOM order is the fixed module order; the Situation band takes the row; at three
 *     columns the Response sits beside the AI summary, a compact Attack chain stacks over
 *     the Scope beside a two-row Activity, and no absence leaves a hole.
 *   - Module titles are `h3` (the band's is visually hidden, over h4 instruments); the modules are the
 *     design system's Panel, never a Card; no chart library.
 *   - Every number on the Summary is a raw count, a recorded time, the time between two
 *     recorded times, an id, quoted data, a threshold of today's policy or a hidden list
 *     that repeats a graphic (`data-summary-value`), or sits inside an explain trigger.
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

  it('renders the modules in the fixed order, the Situation band across, the Response beside the AI summary', () => {
    renderSummary();
    expect(moduleIds()).toEqual(['situation', 'ai-summary', 'response', 'attack-chain', 'activity', 'scope', 'related']);
    expect(classOf('situation')).toContain('@[64rem]/summary:col-span-3');
    expect(classOf('ai-summary')).toContain('@[64rem]/summary:col-span-2');
    expect(classOf('response')).toContain('@[64rem]/summary:col-span-1');
    // The chain takes the row in both forms.
    expect(classOf('attack-chain')).toContain('@[64rem]/summary:col-span-3');
    // Without the events read the Scope is short: it sits beside the Related cases, and
    // the Activity takes the row, so no short panel stands beside a tall one.
    expect(classOf('activity')).toContain('@[64rem]/summary:col-span-3');
    expect(classOf('activity')).not.toContain('row-span-2');
    expect(classOf('scope')).toContain('@[64rem]/summary:col-span-1');
    expect(classOf('related')).toContain('@[64rem]/summary:col-span-2');
  });

  it('gives a compact Attack chain the row too, and the Activity the Scope beside it', () => {
    renderSummary(FULL, { triageMitre: { techniques: [MITRE.techniques[0]], total: 1 } });
    expect(screen.getByTestId('summary-chain-strip')).toHaveAttribute('data-form', 'compact');
    expect(classOf('attack-chain')).toContain('@[64rem]/summary:col-span-3');
    expect(classOf('activity')).not.toContain('row-span');
    expect(classOf('scope')).toContain('@[64rem]/summary:col-span-1');
  });

  it('gives the AI summary the whole row when there is no runbook, and leaves out what has nothing to draw', () => {
    renderSummary(FULL, { runbookRun: null, triageMitre: null, c: { ...FULL, related_case_ids: [] } as unknown as Case });
    expect(moduleIds()).toEqual(['situation', 'ai-summary', 'activity', 'scope']);
    expect(classOf('ai-summary')).toContain('@[64rem]/summary:col-span-3');
    expect(classOf('activity')).toContain('@[64rem]/summary:col-span-3');
    expect(classOf('scope')).toContain('@[64rem]/summary:col-span-3');
  });

  it('keeps the band and the AI summary for a case with nothing else to draw', () => {
    renderSummary({ case_id: 'c9', status: 'new' } as Case, { runbookRun: null, triageMitre: null, rationale: null });
    expect(moduleIds()).toEqual(['situation', 'ai-summary']);
    expect(classOf('ai-summary')).toContain('@[64rem]/summary:col-span-3');
  });

  it('titles every module with an h3 on the panel surface; the band\'s is visually hidden, its instruments h4', () => {
    renderSummary();
    for (const module of document.querySelectorAll('[data-summary-module]')) {
      expect(module.tagName).toBe('SECTION');
      expect(module).toHaveClass('surface-panel');
      expect(module.querySelector('h2')).toBeNull();
      const h3 = module.querySelector('h3');
      expect(h3).not.toBeNull();
      expect(module).toHaveAttribute('aria-labelledby', h3?.id);
      if (module.getAttribute('data-summary-module') === 'situation') {
        // Heading navigation reaches the band (A11Y-5): a hidden h3, then one h4 per instrument.
        expect(h3).toHaveTextContent('Situation');
        expect(h3).toHaveClass('sr-only');
        // (No SLA policy in this fixture, so no SLA instrument.)
        expect(Array.from(module.querySelectorAll('h4')).map((h) => h.textContent)).toEqual(['AI verdict', 'Risk score']);
      } else {
        expect(module.querySelector('h4')).toBeNull();
      }
    }
  });
});

describe('the Summary source', () => {
  const DIR = path.resolve(process.cwd(), 'src/soc/pages/casedetail/summary');
  const files = readdirSync(DIR).filter((name) => /\.tsx?$/.test(name));

  it('imports no Card and no chart library: modules are panels, graphics are hand-built', () => {
    expect(files.length).toBeGreaterThan(5);
    for (const name of files) {
      const text = readFileSync(path.join(DIR, name), 'utf8');
      expect(text, name).not.toMatch(/from '@\/ui\/card'/);
      expect(text, name).not.toMatch(/<Card\b/);
      expect(text, name).not.toMatch(/from 'recharts'|soc\/components\/charts'|charts-soc'/);
    }
  });

  it('never reads the threat context: its one read of its own is the events', () => {
    const text = files.map((name) => readFileSync(path.join(DIR, name), 'utf8')).join('\n');
    expect(text).not.toMatch(/threatContext\(|\/threat-context/);
    expect(text).toMatch(/getCaseEvents\(/);
  });

  it('keeps every graphic under forced colours: fills, hatches and separators map to system colours (A11Y-2)', () => {
    const css = readFileSync(path.resolve(process.cwd(), 'src/styles/theme.css'), 'utf8');
    const start = css.indexOf("the case Summary's graphics under forced colours");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(css.indexOf('@media (forced-colors: active)', start));
    expect(block).toMatch(/\[data-summary-fill\] \{\s*forced-color-adjust: none;\s*background-color: CanvasText !important;/);
    expect(block).toMatch(/\[data-summary-fill='accent'\] \{\s*background-color: Highlight !important;/);
    expect(block).toMatch(/\[data-summary-fill='muted'\] \{\s*background-color: GrayText !important;/);
    // Text inside a marked part (a threshold label) goes back to the system's colours.
    expect(block).toMatch(/\[data-summary-fill\] > :not\(\[data-summary-fill\]\) \{\s*forced-color-adjust: auto;/);
    expect(block).toMatch(/\[data-summary-hatch\] \{[^}]*repeating-linear-gradient\(135deg, GrayText/);
    expect(block).toMatch(/\[data-summary-sep\] \{\s*box-shadow: inset 2px 0 0 Canvas !important;/);
    // A track's ring is a box shadow: forced colours draw a real outline instead.
    const parts = readFileSync(path.join(DIR, 'parts.tsx'), 'utf8');
    expect(parts).toMatch(/export const TRACK =\s*'[^']*forced-colors:outline forced-colors:outline-1/);
    // Every file that draws a fill by token marks it: no Summary graphic is left to Canvas.
    for (const name of files.filter((n) => n.endsWith('.tsx'))) {
      const text = readFileSync(path.join(DIR, name), 'utf8');
      if (/role="img"/.test(text) && /\bbg-(primary|success|critical|high|chart-\d)\b/.test(text)) {
        expect(text, name).toMatch(/data-summary-fill/);
      }
    }
  });
});

describe('numbers on the Summary', () => {
  /**
   * The values a reader takes as they are: a raw count, a recorded time, the time between
   * two recorded times, an id, quoted data, a threshold of today's policy, or a hidden list
   * that repeats a graphic's reading.
   */
  const AS_RECORDED = new Set(['count', 'time', 'span', 'id', 'quoted', 'policy', 'mirror']);

  it('are raw counts, recorded times, ids, quoted data or policy thresholds, or sit inside an explain trigger', () => {
    renderSummary(FULL, { policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 } });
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
    expect(checked).toBeGreaterThan(20);
    expect(loose).toEqual([]);
  });

  it('puts the combined auto-close reading, with its policy bar, inside the decision explainer', () => {
    renderSummary(FULL, { policy: { enabled: true, min_confidence: 0.85, max_risk_score: 30 } });
    const reading = screen.getByTestId('summary-gate-caption');
    // One line on the band; the whole two-condition sentence is the explainer's and the title.
    expect(reading).toHaveTextContent("Below bar 85% · today's policy");
    expect(reading).toHaveAttribute(
      'title',
      "Held for a person by today's policy: confidence 60% is below the 85% bar; risk 23 is at or below the 30 ceiling.",
    );
    expect(reading.closest('[data-explain-trigger]')).not.toBeNull();
  });
});
