/**
 * The one column (Round 20 CHATUI D2, D3, D20; acceptance A1 to A3 and A30, the class and
 * variable contract). jsdom has no layout: the measured edges are M6's.
 *
 *  - one 48rem column, centred, shared by every element; prose at most 40rem;
 *  - a wide block leaves the column only where the lane is at least the column plus 8rem;
 *  - Comfortable, Wide and Full cap the data lane at 48rem, 72rem and 100%;
 *  - the Case Manager embed keeps a 42rem column on the start edge (its fallbacks), and
 *    CONTENT_COL is byte-identical.
 */
import { createElement } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TooltipProvider } from '@/ui/tooltip';
import { UserTurn } from '../UserTurn';
import { userItem } from './fixtures';

import {
  BLOCKS_COL,
  BLOCK_PLACEMENT,
  BREAKOUT_EXTRA_PX,
  CHAT_COL,
  COLUMN_MEASURE,
  COLUMN_PX,
  CONTENT_COL,
  DEFAULT_LANE_WIDTH,
  EMBED_COLUMN_PX,
  LANE_CHOICE_FROM_PX,
  LANE_MAX,
  LANE_MAX_PX,
  LANE_WIDTH_HINT,
  PROSE_COL,
  PROSE_MEASURE,
  PROSE_PX,
  isLaneWidth,
  lanePx,
  laneVars,
  laneWidthChoiceMatters,
  wideBreaksOut,
} from '../lane';

const tokens = (classes: string) => classes.split(/\s+/);

describe('the column (A1)', () => {
  it('is 48rem, centred in the Workspace, with prose at 40rem', () => {
    expect(COLUMN_MEASURE).toBe('48rem');
    expect(COLUMN_PX).toBe(768);
    expect(PROSE_MEASURE).toBe('40rem');
    expect(PROSE_PX).toBe(640);
    const vars = laneVars('full', 935);
    expect(vars['--chat-col']).toBe('48rem');
    expect(vars['--chat-align']).toBe('center');
    expect(vars['--chat-prose']).toBe('40rem');
    // Every block starts on the column's start edge: half the space the column leaves.
    expect(vars['--chat-block-ms']).toBe('max(0px, calc((100% - 48rem) / 2))');
  });

  it('places every column element through the same variables', () => {
    expect(tokens(CHAT_COL)).toEqual(
      expect.arrayContaining(['col-start-2', 'col-end-3', 'w-full', 'min-w-0', 'max-w-[var(--chat-col,42rem)]', '[justify-self:var(--chat-align,start)]']),
    );
    expect(PROSE_COL).toBe('max-w-[var(--chat-prose,100%)]');
    expect(BLOCKS_COL).toContain(BLOCK_PLACEMENT);
    // Every block starts on the column's start edge; compact blocks and the scope line
    // end on its end edge; prose inside a compact block keeps the prose measure.
    expect(BLOCK_PLACEMENT).toContain('[margin-inline-start:var(--chat-block-ms,0px)]');
    expect(BLOCK_PLACEMENT).toContain('max-w-[var(--chat-col,42rem)]');
    expect(BLOCK_PLACEMENT).toContain('max-w-[var(--chat-prose,38rem)]');
    expect(BLOCK_PLACEMENT).toContain('max-w-[var(--chat-wide-max,100%)]');
    expect(BLOCK_PLACEMENT).toContain('[margin-inline-start:var(--chat-wide-ms,var(--chat-block-ms,0px))]');
    // No inset, no hang.
    expect(`${CHAT_COL} ${BLOCKS_COL}`).not.toMatch(/--chat-inset|hang/);
  });

  it('breaks a wide block out only from the column plus 8rem (D3)', () => {
    expect(BREAKOUT_EXTRA_PX).toBe(128);
    expect(wideBreaksOut(888)).toBe(false);
    expect(wideBreaksOut(895)).toBe(false);
    expect(wideBreaksOut(896)).toBe(true);
    expect(wideBreaksOut(1055)).toBe(true);
    // A 935px conversation has an 888px lane: no breakout; wide blocks keep the column.
    expect(Math.round(lanePx(935))).toBe(888);
    expect(laneVars('full', 935)['--chat-wide-max']).toBe('48rem');
    // A 1,135px conversation has a lane over 1,055px: a wide block spans the data lane.
    expect(lanePx(1135)).toBeGreaterThanOrEqual(1055);
    expect(laneVars('full', 1135)['--chat-wide-max']).toBe('100%');
    expect(laneVars('full', 1135)['--chat-wide-ms']).toBe('0px');
  });
});

describe('the question bubble (A3)', () => {
  it('ends on the column\'s end edge, at most 80% of it (88% on a phone), with 14px corners', () => {
    render(createElement(TooltipProvider, null, createElement(UserTurn, { item: userItem('Show failed logins'), headingId: 'h' })));
    const bubble = screen.getByText('Show failed logins');
    expect(tokens(bubble.className)).toEqual(expect.arrayContaining(['max-w-[88%]', '@[30rem]:max-w-[80%]', 'rounded-xl', 'bg-secondary']));
    expect(tokens((bubble.parentElement as HTMLElement).className)).toContain('justify-end');
  });
});

describe('the width preference (A2)', () => {
  it('caps the data lane at 48rem, 72rem and 100%', () => {
    expect(LANE_MAX).toEqual({ comfortable: '48rem', wide: '72rem', full: '100%' });
    expect(LANE_MAX_PX.comfortable).toBe(768);
    expect(LANE_MAX_PX.wide).toBe(1152);
    expect(laneVars('comfortable', 1600)['--chat-lane-max']).toBe('48rem');
    expect(laneVars('wide', 1600)['--chat-lane-max']).toBe('72rem');
    expect(laneVars('full', 1600)['--chat-lane-max']).toBe('100%');
    // Comfortable never breaks out: its lane is the column.
    expect(laneVars('comfortable', 1600)['--chat-wide-max']).toBe('48rem');
    expect(LANE_WIDTH_HINT.comfortable).toBe('Charts and tables stay in the column');
  });

  it('reads an unknown value as Full width', () => {
    expect(DEFAULT_LANE_WIDTH).toBe('full');
    expect(isLaneWidth('wide')).toBe(true);
    expect(isLaneWidth('roomy')).toBe(false);
    expect(isLaneWidth(null)).toBe(false);
  });

  it('offers the choice only when the lane is at least 56rem', () => {
    expect(LANE_CHOICE_FROM_PX).toBe(896);
    expect(laneWidthChoiceMatters(935)).toBe(false);
    expect(laneWidthChoiceMatters(1200)).toBe(true);
  });
});

describe('the Case Manager embed (A30)', () => {
  it('keeps CONTENT_COL byte for byte and a 42rem start-edge column without the variables', () => {
    expect(CONTENT_COL).toBe('col-start-2 col-end-3 min-w-0 w-full max-w-[42rem] justify-self-start');
    expect(EMBED_COLUMN_PX).toBe(672);
    // Without the Workspace's variables the column falls back to 42rem on the start edge.
    expect(CHAT_COL).toContain('var(--chat-col,42rem)');
    expect(CHAT_COL).toContain('var(--chat-align,start)');
    expect(BLOCK_PLACEMENT).toContain('var(--chat-block-ms,0px)');
  });
});
