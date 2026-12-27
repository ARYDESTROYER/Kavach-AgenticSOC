import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { RefreshButton } from '../RefreshButton';

describe('RefreshButton', () => {
  it('uses one stable visible label and invokes a manual refresh', () => {
    const onClick = vi.fn();
    const { container, rerender } = render(
      <RefreshButton onClick={onClick} refreshing={false} />,
    );

    const button = screen.getByRole('button', { name: 'Refresh' });
    const iconSlot = container.querySelector('[aria-hidden="true"]');
    expect(button).toHaveAttribute('aria-busy', 'false');
    expect(button).toBeEnabled();
    expect(iconSlot).toHaveClass('size-4', 'shrink-0');

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(<RefreshButton onClick={onClick} refreshing />);
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    // Round 21 (UIL L6): the press started this busy period, so the glyph turns.
    expect(container.querySelector('svg')).toHaveClass('console-spin');
    expect(screen.getAllByText('Refresh')).toHaveLength(1);
  });

  it('does not turn during a busy period it did not start', () => {
    const { container, rerender } = render(<RefreshButton refreshing={false} />);
    rerender(<RefreshButton refreshing />);
    const button = screen.getByRole('button', { name: 'Refresh' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).not.toHaveAttribute('data-refresh-spinning');
    expect(container.querySelector('svg')).not.toHaveClass('console-spin');
    // A first load (busy from the first render) never turns it either.
    const first = render(<RefreshButton refreshing label="Reload" />);
    expect(first.container.querySelector('svg')).not.toHaveClass('console-spin');
  });

  it('turns after its own press until the busy period ends', () => {
    const onClick = vi.fn();
    const { container, rerender } = render(<RefreshButton onClick={onClick} refreshing={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    rerender(<RefreshButton onClick={onClick} refreshing />);
    const button = screen.getByRole('button', { name: 'Refresh' });
    expect(button).toHaveAttribute('data-refresh-spinning', '');
    expect(container.querySelector('svg')).toHaveClass('console-spin');
    rerender(<RefreshButton onClick={onClick} refreshing={false} />);
    expect(button).not.toHaveAttribute('data-refresh-spinning');
    // The arm is spent: a later busy period nobody pressed for stays still.
    rerender(<RefreshButton onClick={onClick} refreshing />);
    expect(button).not.toHaveAttribute('data-refresh-spinning');
  });

  it('a press with no busy period within a second disarms', () => {
    vi.useFakeTimers();
    try {
      const { container, rerender } = render(<RefreshButton refreshing={false} />);
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      act(() => {
        vi.advanceTimersByTime(1100);
      });
      rerender(<RefreshButton refreshing />);
      expect(container.querySelector('svg')).not.toHaveClass('console-spin');
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses console-spin, never animate-spin', () => {
    const { container, rerender } = render(<RefreshButton refreshing={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    rerender(<RefreshButton refreshing />);
    const svg = container.querySelector('svg') as SVGElement;
    expect(svg).toHaveClass('console-spin');
    expect(svg.getAttribute('class')).not.toMatch(/animate-spin/);
  });

  it('holdFocus keeps a busy button focusable and swallows a second press', () => {
    const onClick = vi.fn();
    const { rerender } = render(<RefreshButton onClick={onClick} refreshing holdFocus />);
    const button = screen.getByRole('button', { name: 'Refresh' });
    button.focus();
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
    rerender(<RefreshButton onClick={onClick} refreshing={false} holdFocus />);
    expect(button).not.toHaveAttribute('aria-disabled');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    // An explicit `disabled` still disables.
    rerender(<RefreshButton onClick={onClick} disabled holdFocus />);
    expect(button).toBeDisabled();
  });

  it('preserves an explicit disabled state and custom visible label', () => {
    render(<RefreshButton disabled label="Reload evidence" />);

    const button = screen.getByRole('button', { name: 'Reload evidence' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'false');
  });
});
