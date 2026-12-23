/**
 * `KpiStrip` owns the phone collapse (Round 21 UIG2-D11): below 640px a strip of more than four
 * tiles shows its first four and "Show all figures (n)"; a pressed tile the collapse would hide
 * opens it. jsdom has no media queries, so the hide is pinned by the grid's class.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { KpiStrip } from '../KpiStrip';
import { KpiTile } from '../KpiTile';
import { PHONE_STRIP_HIDE, PHONE_STRIP_TILES, SHOW_ALL_FIGURES, SHOW_FEWER_FIGURES } from '../kpi-strip-phone';

function strip(count: number, extra: Partial<React.ComponentProps<typeof KpiStrip>> = {}, pressedIndex = -1) {
  return render(
    <KpiStrip label="Case summary" data-testid="strip" className="mb-3" {...extra}>
      {Array.from({ length: count }, (_, i) => (
        <KpiTile
          key={i}
          label={`Tile ${i + 1}`}
          value={String(i)}
          onClick={() => {}}
          pressed={i === pressedIndex}
        />
      ))}
    </KpiStrip>,
  );
}

const grid = () => screen.getByTestId('strip').querySelector('[data-kpi-grid-count] .grid') as HTMLElement;
const toggle = () => document.querySelector('[data-kpi-strip-more]') as HTMLButtonElement | null;

describe('KpiStrip phone collapse', () => {
  it('more than four tiles adds the toggle with its count', () => {
    strip(7);
    expect(PHONE_STRIP_TILES).toBe(4);
    expect(toggle()).toHaveTextContent(SHOW_ALL_FIGURES(7));
    expect(toggle()).toHaveTextContent('Show all figures (7)');
    expect(toggle()).toHaveClass('sm:hidden', 'w-full');
  });

  it('four or fewer adds nothing', () => {
    const { container } = strip(4);
    expect(toggle()).toBeNull();
    expect(container.querySelector('[data-kpi-strip-wrap]')).toBeNull();
    expect(grid().className).not.toContain(PHONE_STRIP_HIDE);
  });

  it('closed hides the fifth tile on and after below 640px', () => {
    strip(6);
    expect(grid().className).toContain(PHONE_STRIP_HIDE);
    expect(PHONE_STRIP_HIDE).toBe('max-sm:[&>*:nth-child(n+5)]:hidden');
    fireEvent.click(toggle() as HTMLButtonElement);
    expect(grid().className).not.toContain(PHONE_STRIP_HIDE);
  });

  it('the toggle names its state, controls the grid and carries data-kpi-strip-more', () => {
    strip(5);
    const button = toggle() as HTMLButtonElement;
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button.getAttribute('aria-controls')).toBe(grid().id);
    expect(grid().id).not.toBe('');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveTextContent(SHOW_FEWER_FIGURES);
    expect(document.activeElement === button || document.activeElement === document.body).toBe(true);
  });

  it('a pressed tile after the fourth opens the strip', () => {
    strip(7, {}, 5);
    expect(grid().className).not.toContain(PHONE_STRIP_HIDE);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    // Show fewer figures still closes it until the next press.
    fireEvent.click(toggle() as HTMLButtonElement);
    expect(grid().className).toContain(PHONE_STRIP_HIDE);
  });

  it('a pressed tile among the first four leaves it closed', () => {
    strip(7, {}, 1);
    expect(grid().className).toContain(PHONE_STRIP_HIDE);
  });

  it('phoneCollapse false never collapses', () => {
    const { container } = strip(8, { phoneCollapse: false });
    expect(toggle()).toBeNull();
    expect(container.querySelector('[data-kpi-strip-wrap]')).toBeNull();
    expect(grid().className).not.toContain(PHONE_STRIP_HIDE);
  });

  it('className, data-testid and the loading aria-busy stay on the panel', () => {
    const { container } = strip(6, { loading: true });
    const panel = screen.getByTestId('strip');
    expect(panel).toHaveAttribute('role', 'group');
    expect(panel).toHaveAccessibleName('Case summary');
    expect(panel).toHaveAttribute('aria-busy', 'true');
    expect(panel).toHaveClass('mb-3');
    const wrap = container.querySelector('[data-kpi-strip-wrap]') as HTMLElement;
    expect(wrap).not.toHaveAttribute('data-testid');
    expect(wrap).not.toHaveAttribute('role');
    expect(wrap.className).toBe('');
  });
});
