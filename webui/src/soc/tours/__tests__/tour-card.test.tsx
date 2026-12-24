/**
 * The step on desktop and in the sheet layout, and the spotlight (Round 21 TOUR SPEC 5.6.2,
 * 10, 12.2): semantics, layers, anatomy, the busy and missing lines, the sheet query.
 */
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Spotlight } from '../Spotlight';
import { TourCard, type StepViewProps } from '../TourCard';
import { SHEET_QUERY, TourSheet } from '../TourSheet';

function props(over: Partial<StepViewProps> = {}): StepViewProps {
  return {
    idBase: 'tour-x',
    tourTitle: 'Search logs',
    n: 2,
    total: 3,
    copy: { title: 'Pick the sources', body: 'Each source shows how many records matched.' },
    missing: false,
    opening: null,
    busy: false,
    nextTour: null,
    headingRef: React.createRef<HTMLHeadingElement>(),
    onNext: vi.fn(),
    onBack: vi.fn(),
    onClose: vi.fn(),
    onNextTour: vi.fn(),
    ...over,
  };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('TourCard', () => {
  it('is a labelled, described, non-modal dialog with no data-state, above the spotlight', () => {
    render(<TourCard {...props()} cardRef={React.createRef()} position={{ top: 10, left: 20 }} />);
    const card = screen.getByRole('dialog', { name: 'Pick the sources' });
    expect(card).not.toHaveAttribute('aria-modal');
    expect(card).not.toHaveAttribute('data-state');
    expect(card).toHaveAttribute('data-tour-step', '');
    expect(card.getAttribute('aria-describedby')).toBe('tour-x-progress tour-x-body');
    expect(card.className).toContain('z-[42]');
    expect(card.parentElement).toBe(document.body);
    // Placed with a transform, as the ring is: moving it is no layout shift.
    expect(card).toHaveStyle({ top: '0px', left: '0px', transform: 'translate(20px, 10px)' });
    expect(screen.getByText('Search logs \u00b7 Step 2 of 3')).toHaveAttribute('id', 'tour-x-progress');
    expect(screen.getByRole('heading', { level: 2 })).toHaveAttribute('tabindex', '-1');
    expect(document.querySelector('[data-tour-dots]')).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelectorAll('[data-tour-dots] span')).toHaveLength(3);
  });

  it('is measured hidden before it is placed', () => {
    render(<TourCard {...props()} cardRef={React.createRef()} position={null} />);
    expect(screen.getByRole('dialog', { hidden: true })).toHaveStyle({ visibility: 'hidden' });
  });

  it('shows Back from step 2, Next before the last step, Done and Next tour on it', () => {
    const p = props({ n: 1 });
    const { rerender } = render(<TourCard {...p} cardRef={React.createRef()} position={{ top: 0, left: 0 }} />);
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    rerender(<TourCard {...props({ n: 3, nextTour: 'Ask the assistant' })} cardRef={React.createRef()} position={{ top: 0, left: 0 }} />);
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next tour: Ask the assistant' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close the tour' }).className).toContain('size-8');
  });

  it('shows the missing line and, while busy, aria-disabled buttons that do nothing and the opening line', () => {
    const p = props({ missing: true, busy: true, opening: 'Opening Logs\u2026' });
    render(<TourCard {...p} cardRef={React.createRef()} position={{ top: 0, left: 0 }} />);
    expect(screen.getByText('This part is not on screen right now.')).toBeInTheDocument();
    expect(screen.getByText('Opening Logs\u2026')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(next);
    fireEvent.keyDown(next, { key: 'ArrowRight' });
    expect(p.onNext).not.toHaveBeenCalled();
    fireEvent.keyDown(next, { key: 'Escape' });
    expect(p.onClose).toHaveBeenCalled();
  });

  it('draws its busy buttons inert, as every busy control does (review TX-5)', () => {
    render(<TourCard {...props({ busy: true, n: 3, nextTour: 'Ask the assistant' })} cardRef={React.createRef()} position={{ top: 0, left: 0 }} />);
    for (const name of ['Back', 'Done', 'Next tour: Ask the assistant']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button.className).toContain('aria-disabled:opacity-50');
      expect(button.className).toContain('aria-disabled:cursor-not-allowed');
    }
  });

  it('keeps the progress dots visible in dark mode and in forced colours (TX2-12)', () => {
    render(<TourCard {...props()} cardRef={React.createRef()} position={{ top: 10, left: 20 }} />);
    const dots = Array.from(document.querySelectorAll('[data-tour-dots] span'));
    expect(dots).toHaveLength(3);
    expect(dots[1].className).toContain('forced-colors:bg-[Highlight]');
    expect(dots[0].className).toContain('bg-muted-foreground/40');
    expect(dots[0].className).toContain('forced-colors:bg-[GrayText]');
  });

  it('gives the focused heading the offset focus ring of the Console (review TX-12)', () => {
    render(<TourCard {...props()} cardRef={React.createRef()} position={{ top: 0, left: 0 }} />);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.className).toContain('focus-visible:ring-offset-2');
    expect(heading.className).toContain('rounded-sm');
  });
});

describe('TourSheet', () => {
  it('is the same dialog contract at the bottom, with 44px buttons', () => {
    render(<TourSheet {...props()} sheetRef={React.createRef()} />);
    const sheet = screen.getByRole('dialog', { name: 'Pick the sources' });
    expect(sheet).not.toHaveAttribute('aria-modal');
    expect(sheet).not.toHaveAttribute('data-state');
    expect(sheet).toHaveAttribute('data-tour-step', '');
    expect(sheet.className).toContain('bottom-0');
    expect(sheet.className).toContain('z-[42]');
    expect(sheet.className).toContain('max-h-[45dvh]');
    expect(screen.getByRole('button', { name: 'Next' }).className).toContain('h-11');
    expect(screen.getByRole('button', { name: 'Close the tour' }).className).toContain('size-11');
    // Review TX-7: on a wide, short window the content keeps the card's measure.
    expect(sheet.firstElementChild?.className).toContain('max-w-xl');
    expect(sheet.firstElementChild?.className).toContain('mx-auto');
  });

  it('docks under the top bar when asked, with its edge and radius on the other side (TX2-1)', () => {
    const { unmount } = render(<TourSheet {...props()} sheetRef={React.createRef()} />);
    const bottom = screen.getByRole('dialog');
    expect(bottom).toHaveAttribute('data-tour-dock', 'bottom');
    expect(bottom.className).toContain('bottom-0');
    expect(bottom.className).toContain('rounded-t-xl');
    unmount();
    render(<TourSheet {...props()} sheetRef={React.createRef()} dock="top" />);
    const top = screen.getByRole('dialog');
    expect(top).toHaveAttribute('data-tour-dock', 'top');
    expect(top.className).toContain('top-14');
    expect(top.className).toContain('rounded-b-xl');
    expect(top.className).not.toContain('bottom-0');
  });

  it('uses the sheet below 768px wide or 480px tall, so a 1280 by 450 window keeps desktop anchors', () => {
    expect(SHEET_QUERY).toBe('(max-width: 767.98px), (max-height: 479.98px)');
  });
});

describe('Spotlight', () => {
  it('is a ring above the navigation, hidden from assistive technology, dimmed on desktop only', () => {
    const box = { top: 10, left: 20, width: 100, height: 40 };
    const { rerender } = render(<Spotlight box={box} dim />);
    const ring = document.querySelector<HTMLElement>('[data-tour-spotlight]');
    expect(ring).toHaveAttribute('aria-hidden', 'true');
    expect(ring?.className).toContain('z-[41]');
    expect(ring?.className).toContain('pointer-events-none');
    expect(ring?.className).toContain('forced-colors:outline-[Highlight]');
    expect(ring?.className).toContain('shadow-[0_0_0_9999px');
    expect(ring).toHaveStyle({ top: '0px', left: '0px', width: '100px', height: '40px', transform: 'translate(20px, 10px)' });
    rerender(<Spotlight box={box} dim={false} />);
    expect(document.querySelector('[data-tour-spotlight]')?.className).not.toContain('shadow-[');
  });
});
