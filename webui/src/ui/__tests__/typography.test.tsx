/**
 * typography: the heading steps match DESIGN_STANDARD §2.4 (round-6 ui-theme #56):
 * H4 = text-lg (16/24, was 14px text-base). Round 19 (UIF): the tracked-capitals Eyebrow
 * overline is gone (labels are sentence case, never tracked capitals).
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import * as typography from '../typography';
import { Heading } from '../typography';

function tokens(el: Element): string[] {
  return el.className.split(/\s+/).filter(Boolean);
}

describe('typography — scale steps match §2.4', () => {
  it('Heading level 4 renders at text-lg (16/24), not text-base', () => {
    const { getByText } = render(<Heading level={4}>Sub heading</Heading>);
    const h = getByText('Sub heading');
    expect(h.tagName).toBe('H4');
    expect(tokens(h)).toContain('text-lg');
    expect(tokens(h)).not.toContain('text-base');
  });

  it('has no tracked-capitals overline (Round 19)', () => {
    expect('Eyebrow' in typography).toBe(false);
  });
});
