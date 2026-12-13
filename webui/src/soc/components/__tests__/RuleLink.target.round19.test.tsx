/**
 * RuleLink's `target` (Round 19 UIX SPEC 5.13): `inline` (the default) keeps the prose
 * look; `block` swaps `inline` and `p-0` for `block py-1`, so a link standing alone in a
 * row has a box at least 24px tall (axe `target-size`, the Auto-tuning finding) and a
 * host's `truncate` still ellipsises on the link element itself.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('@/lib/api-rules', () => ({ getRuleSummary: vi.fn() }));
vi.mock('@/soc/auth', () => {
  const auth = () => ({ username: 'analyst', hasPermission: () => true });
  return { useAuth: auth, useOptionalAuth: auth };
});

import { RuleLink } from '../RuleLink';

const tokens = (el: Element) => el.className.split(/\s+/);

/** The few utilities this test reads, as the built stylesheet defines them. */
function installUtilities() {
  const style = document.createElement('style');
  style.setAttribute('data-test-utilities', '');
  style.textContent = [
    '.block { display: block; }',
    '.inline { display: inline; }',
    '.truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
  ].join('\n');
  document.head.appendChild(style);
  return () => style.remove();
}

afterEach(() => {
  cleanup();
});

describe('RuleLink target (Round 19)', () => {
  it('stays inline with no padding by default', () => {
    render(<RuleLink rule="ET SCAN Nmap" />);
    const link = screen.getByRole('button', { name: 'Open rule ET SCAN Nmap' });
    expect(tokens(link)).toEqual(expect.arrayContaining(['inline', 'p-0']));
    expect(tokens(link)).not.toContain('block');
  });

  it('renders a block with 4px above and below for target="block"', () => {
    render(<RuleLink rule="ET SCAN Nmap" target="block" />);
    const link = screen.getByRole('button', { name: 'Open rule ET SCAN Nmap' });
    expect(tokens(link)).toEqual(expect.arrayContaining(['block', 'py-1']));
    expect(tokens(link)).not.toContain('inline');
    expect(tokens(link)).not.toContain('inline-flex');
    expect(tokens(link)).not.toContain('p-0');
  });

  it('keeps the ellipsis on the link element when the host truncates a long id', () => {
    const remove = installUtilities();
    try {
      const rule = `custom-rule-${'x'.repeat(200)}`;
      render(<RuleLink rule={rule} title={rule} target="block" className="max-w-full truncate" />);
      const link = screen.getByRole('button', { name: `Open rule ${rule}` });
      const style = window.getComputedStyle(link);
      expect(style.display).toBe('block');
      expect(style.textOverflow).toBe('ellipsis');
      expect(style.whiteSpace).toBe('nowrap');
      expect(link).toHaveAttribute('title', rule);
    } finally {
      remove();
    }
  });

  it('keeps a value that opens nothing on its own line for target="block"', () => {
    const { container } = render(<RuleLink rule={'bad\u0000rule'} target="block" />);
    const span = container.querySelector('span');
    expect(span).not.toBeNull();
    expect(tokens(span as Element)).toContain('block');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
