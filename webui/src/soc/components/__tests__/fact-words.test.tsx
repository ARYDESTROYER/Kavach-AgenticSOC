/**
 * Round 21 (UIG1, SPEC 4.1 and 11.1): the case fact words and figures. A state is a glyph and
 * words with no border, fill or padding; a number is a tabular figure; the outcome always draws
 * the actor glyph, never a severity glyph, so the outcome and the severity read apart.
 */
import * as React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Case, CaseFeedback } from '@/lib/types';
import { DESIGN_SYSTEM_CATALOG } from '@/design-system/catalog';
import { DASH, displayBand, displayScore } from '@/lib/format';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/ui/tooltip';
import { caseUrgency, UrgencyPill } from '../badges';
import * as factWords from '../fact-words';
import {
  AiVerdictWord,
  ConfidenceFigure,
  DispositionWord,
  OutcomeGlyph,
  OutcomeWord,
  outcomeTone,
  RiskFigure,
  UrgencyWord,
} from '../fact-words';
import { caseOutcome, type CaseOutcome } from '../outcome';
import { SEMANTIC_ICON } from '../palette';

const TS = '2026-12-20T10:00:00+00:00';

function mk(over: Partial<Case> & { history?: unknown[]; feedback?: CaseFeedback[] } = {}): Case {
  return {
    case_id: 'c1',
    title: 'Case',
    status: 'closed',
    verdict: 'NEEDS_HUMAN',
    confidence: 0.75,
    decision_by: 'agent',
    ...over,
  } as unknown as Case;
}

const classified = (disposition: string) =>
  caseOutcome(
    mk({
      decision_by: 'analyst',
      disposition: disposition as Case['disposition'],
      history: [{ event: 'analyst_action', action: 'close', classified_disposition: disposition, analyst: 'asha.iyer', ts: TS }],
    }),
  );

const OUTCOMES: Record<string, CaseOutcome> = {
  analyst: classified('true_positive'),
  analyst_policy: caseOutcome(mk({ decision_by: 'analyst_policy', verdict: 'FALSE_POSITIVE' })),
  analyst_unrecorded: caseOutcome(mk({ decision_by: 'analyst' })),
  agent_auto: caseOutcome(mk({ verdict: 'FALSE_POSITIVE' })),
  review: caseOutcome(
    mk({
      verdict: 'FALSE_POSITIVE',
      feedback: [
        { ts: TS, analyst: 'asha.iyer', assessment: 'disagree', actual_outcome: 'true_positive', origin: 'auto_close_review', review_id: 'r1' },
      ],
      history: [{ event: 'auto_close_review', review_id: 'r1', feedback_ts: TS, analyst: 'asha.iyer', ts: TS, agrees: false, classified: 'true_positive' }],
    }),
  ),
};

const ACTOR_GLYPH: Record<string, string> = {
  analyst: 'lucide-user-check',
  analyst_policy: 'lucide-user-check',
  review: 'lucide-user-check',
  agent_auto: 'lucide-bot',
  analyst_unrecorded: 'lucide-circle-help',
};

/** The lucide class names of the severity glyphs (the set the outcome must never draw). */
function severityGlyphClasses(): string[] {
  return ['critical', 'high', 'medium', 'low', 'info'].map((band) => {
    const { container } = render(React.createElement(SEMANTIC_ICON[band]));
    const cls = [...(container.querySelector('svg')?.classList ?? [])].find((c) => c.startsWith('lucide-') && c !== 'lucide');
    return cls ?? '';
  });
}

function glyphClass(el: Element): string {
  const svg = el.querySelector('svg');
  return [...(svg?.classList ?? [])].find((c) => c.startsWith('lucide-') && c !== 'lucide') ?? '';
}

describe('OutcomeWord', () => {
  it('renders nothing while the outcome is pending', () => {
    const pending = caseOutcome(mk({ status: 'investigating', decision_by: 'system' }));
    expect(pending.source).toBe('pending');
    const { container } = render(<OutcomeWord outcome={pending} />);
    expect(container.firstChild).toBeNull();
    const compact = render(<OutcomeWord outcome={pending} compact />);
    expect(compact.container.firstChild).toBeNull();
  });

  it.each(Object.keys(OUTCOMES))(
    'compact: the short label, the whole outcome in its title and read text, the actor glyph (%s)',
    (source) => {
      const outcome = OUTCOMES[source];
      expect(outcome.source).toBe(source);
      const { container } = render(<OutcomeWord outcome={outcome} compact />);
      const root = container.firstElementChild as HTMLElement;
      expect(root).toHaveAttribute('data-testid', 'case-outcome');
      expect(root).toHaveAttribute('data-outcome-source', source);
      const full = root.getAttribute('title') ?? '';
      expect(full.length).toBeGreaterThan(0);
      expect(root.querySelector('.sr-only')?.textContent).toBe(`, ${full.toLowerCase()}`);
      expect(glyphClass(root)).toBe(ACTOR_GLYPH[source]);
      if (source === 'analyst' || source === 'analyst_policy') expect(root).toHaveAttribute('data-provenance', 'analyst');
      else expect(root).not.toHaveAttribute('data-provenance');
    },
  );

  it('full uses the same actor glyph as the compact form', () => {
    for (const [source, outcome] of Object.entries(OUTCOMES)) {
      const full = render(<OutcomeWord outcome={outcome} showProvenance={false} />);
      const compact = render(<OutcomeWord outcome={outcome} compact />);
      expect(glyphClass(full.container), source).toBe(ACTOR_GLYPH[source]);
      expect(glyphClass(compact.container), source).toBe(glyphClass(full.container));
      full.unmount();
      compact.unmount();
    }
  });

  it('the outcome never draws a severity glyph', () => {
    const severity = severityGlyphClasses();
    expect(severity.every(Boolean)).toBe(true);
    for (const outcome of Object.values(OUTCOMES)) {
      for (const compact of [true, false]) {
        const { container, unmount } = render(<OutcomeWord outcome={outcome} compact={compact} />);
        const drawn = [...container.querySelectorAll('[data-testid="case-outcome"] > svg')].map(
          (svg) => [...svg.classList].find((c) => c.startsWith('lucide-') && c !== 'lucide') ?? '',
        );
        expect(drawn).toHaveLength(1);
        expect(severity).not.toContain(drawn[0]);
        unmount();
      }
    }
  });

  it('colours the words by the outcome axis and never draws a border or a fill', () => {
    const tones: Record<string, string> = {
      analyst: 'text-critical-text',
      analyst_policy: 'text-info-text',
      analyst_unrecorded: 'text-muted-foreground',
      agent_auto: 'text-info-text',
      review: 'text-warning-text',
    };
    for (const [source, outcome] of Object.entries(OUTCOMES)) {
      expect(outcomeTone(outcome), source).toBe(tones[source]);
      const { container, unmount } = render(<OutcomeWord outcome={outcome} compact />);
      const root = container.firstElementChild as HTMLElement;
      expect(root).toHaveClass(tones[source], 'text-xs', 'font-medium');
      for (const el of [root, ...root.querySelectorAll('*')]) {
        expect(el.getAttribute('class') ?? '', source).not.toMatch(/(^|\s)(bg-|border|rounded|px-|py-)/);
      }
      unmount();
    }
    expect(outcomeTone(classified('suspicious'))).toBe('text-high-text');
    expect(outcomeTone(classified('benign'))).toBe('text-info-text');
    expect(outcomeTone(classified('duplicate'))).toBe('text-muted-foreground');
  });

  it("full: a person's outcome carries the Analyst tag, an automatic close names its verdict", () => {
    const person = render(<OutcomeWord outcome={OUTCOMES.analyst} />);
    expect(person.container.textContent).toContain('True positive');
    expect(person.container.querySelector('[data-provenance="analyst"]')).not.toBeNull();
    person.unmount();
    const bare = render(<OutcomeWord outcome={OUTCOMES.analyst} showProvenance={false} />);
    expect(bare.container.querySelector('[data-provenance]')).toBeNull();
    bare.unmount();
    const auto = render(<OutcomeWord outcome={OUTCOMES.agent_auto} />);
    expect(auto.container.textContent).toBe('Auto-closed as false positive');
    auto.unmount();
    const tp = render(<OutcomeWord outcome={caseOutcome(mk({ verdict: 'TRUE_POSITIVE' }))} />);
    expect(tp.container.textContent).toBe('Auto-closed as true positive');
    tp.unmount();
    const review = render(<OutcomeWord outcome={OUTCOMES.review} />);
    expect(review.container.textContent).toBe(OUTCOMES.review.headline);
    review.unmount();
    expect(render(<OutcomeWord outcome={OUTCOMES.analyst_unrecorded} />).container.textContent).toBe('Outcome not recorded');
  });

  it("the words element is a truncating block (the header's give-way contract)", () => {
    for (const compact of [true, false]) {
      const { container, unmount } = render(<OutcomeWord outcome={OUTCOMES.agent_auto} compact={compact} />);
      const root = container.querySelector('[data-testid="case-outcome"]') as HTMLElement;
      expect(root).toHaveClass('min-w-0', 'max-w-full');
      const words = root.querySelector('span:not(.sr-only)') as HTMLElement;
      expect(words).toHaveClass('block', 'min-w-0', 'truncate');
      unmount();
    }
  });

  it('OutcomeGlyph draws the actor glyph, and nothing while pending', () => {
    const { container } = render(<OutcomeGlyph outcome={OUTCOMES.analyst_unrecorded} className="size-3" />);
    expect(glyphClass(container)).toBe('lucide-circle-help');
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    const pending = caseOutcome(mk({ status: 'new', decision_by: 'system' }));
    expect(render(<OutcomeGlyph outcome={pending} />).container.firstChild).toBeNull();
  });
});

describe('DispositionWord', () => {
  it('keeps the axis colour and its own glyph; none reads Undetermined, muted', () => {
    const cases: Array<[string | null, string, string]> = [
      ['true_positive', 'True positive', 'text-critical-text'],
      ['suspicious', 'Suspicious', 'text-high-text'],
      ['false_positive', 'False positive', 'text-info-text'],
      ['benign', 'Benign', 'text-info-text'],
      ['duplicate', 'Duplicate', 'text-muted-foreground'],
      ['undetermined', 'Undetermined', 'text-muted-foreground'],
      [null, 'Undetermined', 'text-muted-foreground'],
      ['none', 'Undetermined', 'text-muted-foreground'],
    ];
    for (const [value, words, tone] of cases) {
      const { container, unmount } = render(<DispositionWord disposition={value} />);
      const root = container.firstElementChild as HTMLElement;
      expect(root.textContent).toBe(words);
      expect(root).toHaveClass(tone);
      expect(root.className).not.toMatch(/(^|\s)(bg-|border|rounded)/);
      expect(root.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      unmount();
    }
    // The value glyph (not an actor glyph): suspicious draws its triangle, as the chip did.
    const sus = render(<DispositionWord disposition="suspicious" />);
    expect(glyphClass(sus.container)).toBe('lucide-triangle-alert');
  });
});

describe('AiVerdictWord', () => {
  it('label, words, confidence, no border; previous dims glyph and words', () => {
    const { container, rerender } = render(<AiVerdictWord verdict="NEEDS_HUMAN" confidence={0.55} />);
    const root = screen.getByTestId('case-ai-verdict');
    expect(root.textContent).toBe('AI verdictNeeds human review55%');
    expect(root).toHaveAttribute('data-verdict-state', 'current');
    expect(root).toHaveAttribute('title', 'The AI verdict is a recommendation; a person or the deterministic policy decides.');
    expect(root.className).not.toMatch(/(^|\s)(bg-|border|rounded|px-)/);
    expect(container.querySelector('svg')).toHaveClass('text-primary');
    rerender(<AiVerdictWord verdict="NEEDS_HUMAN" confidence={0.55} previous />);
    expect(screen.getByTestId('case-ai-verdict')).toHaveAttribute('data-verdict-state', 'previous');
    expect(container.querySelector('svg')).toHaveClass('text-muted-foreground');
    expect(screen.getByText('Needs human review')).toHaveClass('text-muted-foreground');
    rerender(<AiVerdictWord verdict="TRUE_POSITIVE" labelled={false} />);
    expect(screen.getByTestId('case-ai-verdict').textContent).toBe('True positive');
    rerender(<AiVerdictWord verdict="TRUE_POSITIVE" labelClassName="hidden" />);
    expect(screen.getByText('AI verdict', { selector: '.sr-only' })).toBeInTheDocument();
  });

  it('with no verdict reads Not yet assessed, muted', () => {
    const { container } = render(<AiVerdictWord verdict={null} confidence={0.9} />);
    const root = screen.getByTestId('case-ai-verdict');
    expect(root.textContent).toBe('AI verdictNot yet assessed');
    expect(root).not.toHaveAttribute('title');
    expect(container.querySelector('svg')).toHaveClass('text-muted-foreground');
  });
});

describe('RiskFigure', () => {
  it.each([
    [21, '21', 'Low', 'low'],
    [22, '22', 'Medium', 'medium'],
    [47, '47', 'Medium', 'medium'],
    [48, '48', 'High', 'high'],
    [73, '73', 'High', 'high'],
    [74, '74', 'Critical', 'critical'],
    [-5, '0', 'Low', 'low'],
    [140, '100', 'Critical', 'critical'],
  ])('band words at the ladder edges: %s reads "Risk %s %s"', (score, n, word, band) => {
    const { container } = render(<RiskFigure score={score} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.textContent).toBe(`Risk ${n} ${word}`);
    expect(root).toHaveAttribute('data-risk-band', band);
    expect(screen.getByText(word)).toHaveClass(`text-${band}-text`, 'font-medium');
    expect(screen.getByText(n)).toHaveClass('text-foreground');
    expect(root).toHaveClass('tabular-nums');
  });

  it('rounds as the explainer does', () => {
    for (const [score, n, band] of [
      [21.5, 22, 'medium'],
      [47.5, 48, 'high'],
      [73.5, 74, 'critical'],
    ] as const) {
      expect(displayScore(score)).toBe(n);
      expect(displayBand(score)).toBe(band);
      const { container, unmount } = render(<RiskFigure score={score} />);
      expect(container.firstElementChild).toHaveAttribute('data-risk-band', band);
      expect(container.textContent).toMatch(new RegExp(`^Risk ${n} `));
      unmount();
    }
  });

  it('without a label, without the band word, with a band class, and with no score', () => {
    expect(render(<RiskFigure score={21} label={null} />).container.textContent).toBe('21 Low');
    expect(render(<RiskFigure score={21} bandWord={false} />).container.textContent).toBe('Risk 21');
    const banded = render(<RiskFigure score={80} bandClassName="hidden @[44rem]/case:inline" />);
    expect(banded.getByText('Critical')).toHaveClass('hidden');
    const none = render(<RiskFigure score={null} />);
    expect(none.container.textContent).toBe(`Risk ${DASH}not scored`);
    expect(none.container.firstElementChild).toHaveAttribute('data-risk-band', '');
    expect(none.container.querySelector('.sr-only')?.textContent).toBe('not scored');
  });
});

describe('ConfidenceFigure', () => {
  it('reads 0 to 1 and 0 to 100 alike, takes a suffix, and says Confidence not recorded when there is none', () => {
    expect(render(<ConfidenceFigure confidence={0.55} />).container.textContent).toBe('55%');
    expect(render(<ConfidenceFigure confidence={55} />).container.textContent).toBe('55%');
    const suffixed = render(<ConfidenceFigure confidence={0.82} suffix=" confidence" />);
    expect(suffixed.container.textContent).toBe('82% confidence');
    expect(suffixed.getByText('82%')).toHaveClass('tabular-nums', 'text-foreground');
    const none = render(<ConfidenceFigure confidence={null} />);
    expect(none.getByText('Confidence not recorded')).toHaveClass('sr-only');
    // No colour by value: the product defines no confidence bands.
    const low = render(<ConfidenceFigure confidence={0.2} />);
    expect(low.container.innerHTML).not.toMatch(/text-(critical|high|medium|low|success)/);
  });
});

describe('UrgencyWord', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('agrees with UrgencyPill for every input in the table', () => {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    const inputs: Array<{ createdAt?: string | null; riskScore?: number | null; status?: string | null; band?: string | null }> = [
      { createdAt: hoursAgo(1), riskScore: 10, status: 'new' },
      { createdAt: hoursAgo(3), riskScore: 40, status: 'investigating' },
      { createdAt: hoursAgo(10), riskScore: 50, status: 'escalated' },
      { createdAt: hoursAgo(30), riskScore: 70, status: 'needs_human' },
      { createdAt: hoursAgo(30), riskScore: 90, status: 'closed' },
      { createdAt: hoursAgo(1), riskScore: 10, status: 'new', band: 'critical' },
      { createdAt: hoursAgo(1), riskScore: 10, status: 'resolved', band: 'critical' },
      { createdAt: null, riskScore: null, status: null, band: 'bogus' },
    ];
    // What is drawn (the word's screen reader text is its own, pinned below).
    const visible = (el: HTMLElement) => {
      const copy = el.cloneNode(true) as HTMLElement;
      for (const sr of copy.querySelectorAll('.sr-only')) sr.remove();
      return copy.textContent;
    };
    for (const input of inputs) {
      const pill = render(<UrgencyPill {...input} />);
      const word = render(<UrgencyWord {...input} />);
      const expected = caseUrgency(input);
      expect(visible(word.container), JSON.stringify(input)).toBe(pill.container.textContent);
      expect(word.container.firstElementChild).toHaveAttribute('data-urgency', expected?.band ?? '');
      pill.unmount();
      word.unmount();
    }
  });

  it('a closed case draws the dash and reads "Not urgent", as the risk and confidence figures do', () => {
    const { container } = render(<UrgencyWord riskScore={90} status="closed" />);
    const word = container.firstElementChild as HTMLElement;
    expect(word).toHaveAttribute('data-urgency', '');
    expect(word.querySelector('[aria-hidden]')).toHaveTextContent('\u2014');
    expect(word.querySelector('.sr-only')).toHaveTextContent('Not urgent');
  });
});

describe('the fact components', () => {
  it('each forwards its ref and its props', () => {
    const outcome = OUTCOMES.agent_auto;
    const items: Array<[string, (ref: React.Ref<HTMLSpanElement>) => React.ReactElement]> = [
      ['OutcomeWord', (ref) => <OutcomeWord ref={ref} outcome={outcome} compact data-probe="x" />],
      ['OutcomeWord full', (ref) => <OutcomeWord ref={ref} outcome={OUTCOMES.analyst} data-probe="x" />],
      ['DispositionWord', (ref) => <DispositionWord ref={ref} disposition="benign" data-probe="x" />],
      ['AiVerdictWord', (ref) => <AiVerdictWord ref={ref} verdict="TRUE_POSITIVE" data-probe="x" />],
      ['RiskFigure', (ref) => <RiskFigure ref={ref} score={30} data-probe="x" />],
      ['ConfidenceFigure', (ref) => <ConfidenceFigure ref={ref} confidence={0.4} data-probe="x" />],
      ['UrgencyWord', (ref) => <UrgencyWord ref={ref} riskScore={90} status="new" data-probe="x" />],
    ];
    for (const [name, make] of items) {
      const ref = React.createRef<HTMLSpanElement>();
      const { container, unmount } = render(make(ref));
      expect(ref.current, name).toBeInstanceOf(HTMLSpanElement);
      expect(ref.current, name).toBe(container.firstElementChild);
      expect(ref.current, name).toHaveAttribute('data-probe', 'x');
      unmount();
    }
  });

  it('a Radix tooltip trigger takes ConfidenceFigure directly, with no console error', () => {
    const spy = vi.spyOn(console, 'error');
    render(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <ConfidenceFigure confidence={0.82} suffix=" confidence" />
          </TooltipTrigger>
          <TooltipContent>The agent's confidence</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    expect(screen.getByText('82%').parentElement).toHaveAttribute('data-state', 'closed');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('renders an unknown disposition as plain text', () => {
    const { container } = render(<DispositionWord disposition="made_up_value" />);
    expect(container.textContent).toBe('Made up value');
    expect(container.firstElementChild).toHaveClass('text-muted-foreground');
    expect(glyphClass(container)).toBe('lucide-circle-help');
  });

  it('never renders markup from a value', () => {
    const value = '<img src=x onerror=alert(1)>';
    const { container } = render(
      <>
        <DispositionWord disposition={value} />
        <AiVerdictWord verdict={value} />
        <UrgencyWord band={value} riskScore={10} />
      </>,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img');
  });

  it('the catalogue lists the six new entries and each module export resolves', () => {
    const ids = ['outcome-word', 'disposition-word', 'ai-verdict-word', 'risk-figure', 'confidence-figure', 'urgency-word'].map(
      (id) => `feedback.${id}`,
    );
    const entries = DESIGN_SYSTEM_CATALOG.components.filter((c) => (ids as string[]).includes(c.id));
    expect(entries.map((c) => c.id).sort()).toEqual([...ids].sort());
    for (const entry of entries) {
      expect(entry.module).toBe('@/soc/components/fact-words');
      expect((factWords as Record<string, unknown>)[entry.exportName], entry.exportName).toBeTruthy();
    }
  });
});
