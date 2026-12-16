/**
 * The block frame (Round 20 CHATUI D6, SPEC 5.2, 6.9, A18): a framed block sits on the
 * panel surface with 20px sides (a Brief 24px; both 16px in a phone's block column) and one
 * control at rest, ⋯; prose and notes carry no frame; a placeholder is the same frame with
 * the block's own title and caption.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/soc/components/announcer', () => ({ useAnnouncer: () => vi.fn() }));
vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn(async () => true), default: vi.fn(async () => true) }));

import AnswerBlocks from '../AnswerBlocks';
import { BLOCK_FRAME, BRIEF_FRAME, BlockPlaceholder, TYPE_TITLE, frameTitle, isBareBlock } from '../BlockFrame';
import { galleryBlock } from '../__fixtures__/gallery';
import { placeholderBodyHeight } from '../placeholder-geometry';
import type { AnswerBlock } from '../schema';

const show = (blocks: AnswerBlock[]) => render(<AnswerBlocks blocks={blocks} messageId="m1" />);
const classes = (value: string) => value.split(/\s+/).filter(Boolean);

describe('the frame classes (A18)', () => {
  it('a framed block is the panel surface, 20px at the sides from 28rem and 16px below it', () => {
    expect(classes(BLOCK_FRAME)).toEqual(
      expect.arrayContaining(['surface-panel', 'rounded-xl', 'px-[var(--frame-px)]', '[--frame-px:1rem]', '@[28rem]/blocks:[--frame-px:1.25rem]']),
    );
    expect(BLOCK_FRAME).not.toMatch(/\bborder\b|shadow/);
  });

  it('a Brief is padded 24px (16px on a phone)', () => {
    expect(classes(BRIEF_FRAME)).toEqual(expect.arrayContaining(['surface-panel', '[--frame-px:1rem]', '@[28rem]/blocks:[--frame-px:1.5rem]']));
  });
});

describe('framed and bare blocks (A18)', () => {
  it('frames a chart on the panel with one control at rest, ⋯', () => {
    show([galleryBlock('mtta-trend')]);
    const figure = screen.getAllByRole('figure')[0];
    expect(figure).toHaveClass('surface-panel', 'rounded-xl');
    const caption = figure.querySelector('figcaption') as HTMLElement;
    const buttons = within(caption).getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName(/^More actions for /);
  });

  it('frames a Brief as a document padded 24px', () => {
    show([galleryBlock('shift-brief')]);
    const brief = document.querySelector('[data-block-type="report"]') as HTMLElement;
    expect(brief).toHaveClass('surface-panel', '@[28rem]/blocks:[--frame-px:1.5rem]');
  });

  it('draws prose and notes without a frame', () => {
    const note = galleryBlock('note');
    expect(isBareBlock(note)).toBe(true);
    show([note]);
    expect(document.querySelector('.surface-panel')).toBeNull();
  });
});

describe('the placeholder is the frame (A18)', () => {
  it('carries the block’s own title and caption, and a body of the derived height', () => {
    const chart = galleryBlock('mtta-trend');
    render(<BlockPlaceholder block={chart} width={720} />);
    const frame = document.querySelector('[data-placeholder]') as HTMLElement;
    expect(frame.className).toBe(BLOCK_FRAME);
    expect(frame).toHaveTextContent(frameTitle(chart));
    if (chart.caption) expect(frame).toHaveTextContent(chart.caption);
    const body = frame.querySelector('[data-placeholder-body]') as HTMLElement;
    expect(body.style.height).toBe(`${placeholderBodyHeight(chart, 720)}px`);
    // Motionless: never a pulse or a dashed box.
    expect(frame.innerHTML).not.toMatch(/animate-|border-dashed/);
  });

  it('frames a Brief placeholder as the Brief', () => {
    render(<BlockPlaceholder block={galleryBlock('shift-brief')} width={720} />);
    expect((document.querySelector('[data-placeholder]') as HTMLElement).className).toBe(BRIEF_FRAME);
  });

  it('draws a bare placeholder for prose', () => {
    render(<BlockPlaceholder block={galleryBlock('note')} width={720} />);
    const box = document.querySelector('[data-placeholder]') as HTMLElement;
    expect(box.className).not.toContain('surface-panel');
  });

  it('falls back to the type’s title for an untitled block', () => {
    const table = { ...galleryBlock('signins'), title: undefined } as unknown as AnswerBlock;
    expect(frameTitle(table)).toBe(TYPE_TITLE.table);
  });
});
