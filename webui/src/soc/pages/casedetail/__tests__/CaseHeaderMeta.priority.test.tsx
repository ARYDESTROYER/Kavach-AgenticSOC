/**
 * The case header's meta strip gives the status words priority (Round 16 WP16): on a short
 * line the owner's name gives way first (down to its disk), then the verdict chip's words,
 * and the status words or the outcome only once both are at their minimum.
 *
 * jsdom does no layout, so this pins the flex contract that decides who shrinks; the seeded
 * Demo check measures it at 1440 by 900 and 390 by 844.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), caseAssign: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import type { Case, SlaPolicy } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { caseOutcome } from '@/soc/components/outcome';

import { CaseHeaderMeta, META_OUTCOME, META_RUN_ROOM, META_SHRINK, outcomePhoneWord } from '../CaseHeaderMeta';

const LONG_OWNER = 'maximilian.alexander-worthington@soc.example.org';

function renderMeta(over: Partial<Case> = {}, slaPolicy: SlaPolicy | null = null) {
  const c = {
    case_id: 'case-prio',
    case_number: 'CASE-0042',
    status: 'needs_human',
    verdict: 'NEEDS_HUMAN',
    confidence: 0.91,
    risk_score: 74,
    assignee: LONG_OWNER,
    ...over,
  } as unknown as Case;
  return render(
    <TooltipProvider>
      <CaseHeaderMeta
        c={c}
        outcome={caseOutcome(c)}
        users={[]}
        canAssign={false}
        slaPolicy={slaPolicy}
        onCaseChange={vi.fn()}
        ownerOpen={false}
        onOwnerOpenChange={vi.fn()}
      />
    </TooltipProvider>,
  );
}

const classesOf = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);

/** The element's flex-shrink weight, read from its Tailwind classes (1 for `shrink`). */
function shrinkWeight(el: Element | null): number {
  const classes = classesOf(el);
  if (classes.includes('shrink-0')) return 0;
  const custom = classes.map((c) => /^shrink-\[(\d+(?:\.\d+)?)\]$/.exec(c)?.[1]).find(Boolean);
  if (custom) return Number(custom);
  return 1; // `shrink`, or the flex default
}

describe('the case header meta strip gives the status words priority', () => {
  it('shrinks the owner name first, then the verdict, then the status words, a million times apart', () => {
    renderMeta();
    const owner = shrinkWeight(screen.getByTestId('case-detail-owner'));
    const verdict = shrinkWeight(document.querySelector('[data-meta-item="verdict"]'));
    const status = shrinkWeight(screen.getByTestId('case-detail-status'));
    expect(status).toBeGreaterThanOrEqual(1); // no weight under 1 (CSS Flexbox 9.7)
    expect(verdict).toBeGreaterThanOrEqual(status * 1e6);
    expect(owner).toBeGreaterThanOrEqual(verdict * 1e6);
    expect(screen.getByTestId('case-detail-status')).toHaveTextContent('Open · awaiting analyst');
  });

  it('lets only the words truncate, and keeps the owner disk and the confidence whole', () => {
    renderMeta();
    expect(classesOf(screen.getByTestId('case-detail-owner'))).toContain('min-w-5');
    expect(classesOf(screen.getByTestId('case-detail-owner-name'))).toEqual(expect.arrayContaining(['min-w-0', 'truncate']));
    const chip = screen.getByTestId('case-ai-verdict');
    expect(classesOf(within(chip).getByText('Needs human review'))).toEqual(expect.arrayContaining(['min-w-0', 'truncate']));
    expect(classesOf(within(chip).getByText('91%'))).not.toContain('truncate');
    const words = within(screen.getByTestId('case-detail-status')).getByText('Open · awaiting analyst');
    expect(classesOf(words)).toEqual(expect.arrayContaining(['min-w-0', 'truncate']));
  });

  it('gives the outcome of an ended case the same last place', () => {
    renderMeta({ status: 'closed', disposition: 'false_positive', decision_by: 'analyst' } as Partial<Case>);
    const outcome = document.querySelector('[data-meta-item="outcome"]');
    expect(outcome).not.toBeNull();
    const owner = shrinkWeight(screen.getByTestId('case-detail-owner'));
    expect(shrinkWeight(outcome)).toBeGreaterThanOrEqual(1);
    expect(owner).toBeGreaterThanOrEqual(shrinkWeight(outcome) * 1e12);
  });

  it('keeps a small floor under the status words, so they truncate but never vanish (XFCM)', () => {
    renderMeta();
    expect(classesOf(screen.getByTestId('case-detail-status'))).toContain('min-w-14');
    expect(META_SHRINK.status).toMatch(/\bmin-w-14\b/);
  });
});

describe('the meta strip makes room for the AI run chip (XFCM)', () => {
  // jsdom evaluates neither container queries nor `:has`, so this pins the classes; the
  // seeded Demo check measures them at 1440 by 900 (a 779px strip) and 1920 by 1080.
  const POLICY = {
    enabled: true,
    business_hours_only: false,
    targets: { P3: { response_minutes: 120, resolve_minutes: 1440 } },
  } as unknown as SlaPolicy;

  it('keys the room on the chip itself: the strip is the :has group', () => {
    renderMeta();
    expect(classesOf(screen.getByTestId('case-detail-meta'))).toContain('group/meta');
    expect(META_RUN_ROOM.strip).toBe('group/meta');
  });

  it('lets the SLA give way below a 64rem pane while the chip shows (it stays in the inspector)', () => {
    renderMeta({ priority_level: 'P3', created_at: new Date(Date.now() - 26 * 60_000).toISOString() } as Partial<Case>, POLICY);
    const sla = classesOf(screen.getByTestId('case-detail-sla'));
    expect(sla).toEqual(
      expect.arrayContaining([
        'group-has-[[data-meta-item=ai-run]]/meta:hidden',
        '@[64rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline-flex',
      ]),
    );
    // Without the chip it keeps its own rule (from 52rem).
    expect(sla).toContain('@[52rem]/case:inline-flex');
  });

  it("lets the owner's name give way below a 56rem pane while the chip shows (the monogram stays)", () => {
    renderMeta();
    const name = classesOf(screen.getByTestId('case-detail-owner-name'));
    expect(name).toEqual(
      expect.arrayContaining([
        'group-has-[[data-meta-item=ai-run]]/meta:hidden',
        '@[56rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline',
      ]),
    );
    // The owner control itself, with its disk and its name for assistive technology, stays.
    expect(classesOf(screen.getByTestId('case-detail-owner'))).not.toContain('hidden');
  });

  it('hides the verdict label word while the chip shows, the finished window included', () => {
    renderMeta();
    const label = within(screen.getByTestId('case-ai-verdict')).getByText('AI verdict', { selector: '[aria-hidden="true"]' });
    expect(classesOf(label)).toEqual(
      expect.arrayContaining(['hidden', '@[48rem]/case:inline', 'group-has-[[data-meta-item=ai-run]]/meta:hidden']),
    );
  });

  it('lets the review chip give way below 64rem while the run chip shows', () => {
    const c = { case_id: 'case-r', case_number: 'CASE-0043', status: 'closed', decision_by: 'agent', verdict: 'FALSE_POSITIVE' } as unknown as Case;
    render(
      <TooltipProvider>
        <CaseHeaderMeta
          c={c}
          outcome={caseOutcome(c)}
          users={[]}
          canAssign={false}
          onCaseChange={vi.fn()}
          ownerOpen={false}
          onOwnerOpenChange={vi.fn()}
          onStartReview={vi.fn()}
        />
      </TooltipProvider>,
    );
    expect(classesOf(screen.getByTestId('case-review-chip'))).toEqual(
      expect.arrayContaining([
        'group-has-[[data-meta-item=ai-run]]/meta:hidden',
        '@[64rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline-flex',
      ]),
    );
  });
});

describe('the outcome of an ended case gives way cleanly (XFUI2)', () => {
  // The seeded Demo showed the badge cut by its own item at 390 and 768: "True positive"
  // lost its right border with the Analyst tag half out of view, and "Auto-closed as false
  // positive" was cut mid word, with no ellipsis. jsdom does no layout, so this pins the
  // contract the seeded Demo check measures: the element that holds the words is a
  // truncating block that may shrink, the tag never shrinks and goes first, and the whole
  // outcome stays on hover and for assistive technology.
  const CLASSIFIED = {
    status: 'closed',
    verdict: 'TRUE_POSITIVE',
    decision_by: 'analyst',
    disposition: 'true_positive',
    history: [
      {
        event: 'analyst_action',
        action: 'set_disposition',
        classified_disposition: 'true_positive',
        analyst: 'asha',
        ts: '2026-11-20T10:00:00Z',
      },
    ],
  } as unknown as Partial<Case>;
  const AUTO_CLOSED = { status: 'closed', decision_by: 'agent', verdict: 'FALSE_POSITIVE' } as Partial<Case>;
  const POLICY = { status: 'closed', decision_by: 'analyst_policy', verdict: 'FALSE_POSITIVE' } as Partial<Case>;
  const UNRECORDED = { status: 'closed', decision_by: 'analyst', disposition: 'false_positive' } as Partial<Case>;

  /** Its own classes plus what its parent sets on its children (`[&>*]:x`). */
  function effectiveClasses(el: Element): string[] {
    const inherited = classesOf(el.parentElement)
      .filter((c) => c.startsWith('[&>*]:'))
      .map((c) => c.slice('[&>*]:'.length));
    return [...classesOf(el), ...inherited];
  }

  /** The element whose own text node holds the outcome's words. */
  function wordsHolder(item: Element, words: string): Element {
    const holder = Array.from(item.querySelectorAll('*')).find((el) =>
      Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() === words),
    );
    if (!holder) throw new Error(`No element holds "${words}".`);
    return holder;
  }

  function expectTruncates(words: string) {
    const item = document.querySelector('[data-meta-item="outcome"]');
    expect(item).not.toBeNull();
    const badge = wordsHolder(item!, words);
    // A block that may shrink below its words and ends them in an ellipsis.
    expect(effectiveClasses(badge)).toEqual(expect.arrayContaining(['block', 'min-w-0', 'truncate']));
    // Every box between the badge and the item may shrink too, so the badge gets the room
    // the item has, never more.
    for (let node = badge.parentElement; node && node !== item; node = node.parentElement) {
      expect(classesOf(node)).toContain('min-w-0');
    }
    return { item: item!, badge };
  }

  it('truncates an automatic close with an ellipsis, the whole outcome on hover', () => {
    renderMeta(AUTO_CLOSED);
    const { item } = expectTruncates('Auto-closed as false positive');
    expect(item).toHaveAttribute('title', 'Auto-closed as false positive');
  });

  it('drops the Analyst tag first, whole, then truncates the classification', () => {
    renderMeta(CLASSIFIED);
    const { item, badge } = expectTruncates('True positive');
    expect(item).toHaveAttribute('title', 'Closed as true positive by an analyst');
    const tag = item.querySelector('[data-provenance="analyst"]');
    expect(tag).not.toBeNull();
    // The tag is not inside the truncating badge, never shrinks, and gives way below a
    // 36rem pane (with the long severity label).
    expect(badge.contains(tag)).toBe(false);
    expect(classesOf(tag)).toEqual(expect.arrayContaining(['hidden', 'shrink-0', '@[36rem]/case:inline-flex']));
    // Its word stays for assistive technology wherever the tag is hidden.
    const word = within(item as HTMLElement)
      .getAllByText('Analyst')
      .find((el) => classesOf(el).includes('sr-only'));
    expect(word).toBeDefined();
    expect(classesOf(word!)).toContain('@[36rem]/case:hidden');
  });

  it('lets the Analyst tag make room for the AI run chip below a 64rem pane', () => {
    renderMeta(CLASSIFIED);
    const item = document.querySelector('[data-meta-item="outcome"]');
    expect(classesOf(item?.querySelector('[data-provenance="analyst"]') ?? null)).toEqual(
      expect.arrayContaining([
        'group-has-[[data-meta-item=ai-run]]/meta:hidden',
        '@[64rem]/case:group-has-[[data-meta-item=ai-run]]/meta:inline-flex',
      ]),
    );
    expect(META_OUTCOME.tagWord).toMatch(/@\[36rem\]\/case:group-has-\[\[data-meta-item=ai-run\]\]\/meta:inline/);
  });

  it('truncates a declared-benign close and an outcome not recorded the same way', () => {
    const { unmount } = renderMeta(POLICY);
    expectTruncates('Declared benign');
    expect(document.querySelector('[data-meta-item="outcome"] [data-provenance="analyst"]')).not.toBeNull();
    unmount();
    renderMeta(UNRECORDED);
    expectTruncates('Outcome not recorded');
    expect(document.querySelector('[data-meta-item="outcome"] [data-provenance]')).toBeNull();
  });

  it('drops the Analyst tag whole on any short line, not only in a narrow pane', () => {
    // A long case number (an operator's template, "CASE-crowdstrike-2026-000041") leaves
    // the item short on a 36rem pane or wider, where the tag shows. Live, the badge's
    // words shrank to an ellipsis beside a whole tag, and at the item's floor the tag was
    // cut by the item. The item is one clipped 20px line that wraps, so the tag, after the
    // badge and beside it on that line, moves to the hidden second line first.
    renderMeta({ ...CLASSIFIED, case_number: 'CASE-crowdstrike-2026-000041' });
    const item = document.querySelector('[data-meta-item="outcome"]');
    expect(item).not.toBeNull();
    expect(classesOf(item)).toEqual(expect.arrayContaining(['h-5', 'flex-wrap', 'content-start', 'overflow-hidden']));
    // No row gap: the second line starts where the clip ends.
    expect(classesOf(item).some((c) => c === 'gap-1' || c.startsWith('gap-y-'))).toBe(false);
    // From a 30rem pane the line's items are the badge (in the box that is read, not seen,
    // on a phone) and the tag; the phone's short word and the tag's word are not on it.
    const flexChildren = Array.from(item!.children).filter((el) => {
      const classes = classesOf(el);
      if (classes.includes('@[30rem]/case:hidden')) return false;
      return !classes.includes('sr-only') || classes.includes('@[30rem]/case:not-sr-only');
    });
    const tag = item!.querySelector('[data-provenance="analyst"]');
    // The badge and the tag are the line's two items, the badge first.
    expect(flexChildren).toHaveLength(2);
    expect(within(flexChildren[0] as HTMLElement).getByTestId('case-outcome')).toBeInTheDocument();
    expect(flexChildren[1]).toBe(tag);
    // The tag never shrinks, so it wraps whole; the badge keeps the line and truncates.
    expect(classesOf(tag)).toContain('shrink-0');
  });

  it('shows a short word on a phone, never a cut one, and keeps the whole badge for assistive technology (Round 18)', () => {
    const cases: Array<[Partial<Case>, string]> = [
      [CLASSIFIED, 'TP'],
      [AUTO_CLOSED, 'Auto-closed'],
      [POLICY, 'Benign'],
      [UNRECORDED, 'Not recorded'],
    ];
    for (const [record, word] of cases) {
      const { unmount } = renderMeta(record);
      const item = document.querySelector('[data-meta-item="outcome"]')!;
      const short = item.querySelector('[data-testid="case-outcome-short"]');
      expect(short).toHaveTextContent(word);
      expect(short).toHaveAttribute('aria-hidden');
      expect(classesOf(short)).toEqual(expect.arrayContaining(['shrink-0', '@[30rem]/case:hidden']));
      // The whole badge is read on a phone (visually hidden), and seen from a 30rem pane.
      const reader = item.querySelector('[data-testid="case-outcome"]')!.parentElement!;
      expect(classesOf(reader)).toEqual(expect.arrayContaining(['sr-only', '@[30rem]/case:not-sr-only']));
      unmount();
    }
    expect(outcomePhoneWord({ source: 'analyst', disposition: 'false_positive', shortLabel: 'False positive' } as never)).toBe('FP');
    expect(outcomePhoneWord({ source: 'analyst', disposition: 'benign', shortLabel: 'Benign' } as never)).toBe('Benign');
  });

  it('keeps the XFCM priority: the outcome keeps the status floor and shrinks last', () => {
    renderMeta(CLASSIFIED);
    const item = document.querySelector('[data-meta-item="outcome"]');
    expect(classesOf(item)).toEqual(expect.arrayContaining(['min-w-14', 'overflow-hidden']));
    expect(shrinkWeight(item)).toBe(1);
    expect(shrinkWeight(screen.getByTestId('case-detail-owner'))).toBeGreaterThanOrEqual(1e12);
  });
});
