/**
 * Round 21 (KGD): `InlineMarks` draws the same two marks as the What's new `InlineText`, which
 * it mirrors rather than imports (see `marks.tsx`).
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { InlineText } from '@/soc/whats-new/InlineText';

import { InlineMarks } from '../marks';

const SAMPLES = [
  'Select **Test connection** and paste `encoded`.',
  'No marks at all.',
  '**open bold and `code`',
  'Shown as text: <b>bold</b> [link](https://example.com) `a` **b** `c`',
];

describe('InlineMarks', () => {
  it.each(SAMPLES)('renders %j exactly as InlineText does', (text) => {
    const ours = render(<InlineMarks text={text} />).container.innerHTML;
    const theirs = render(<InlineText text={text} />).container.innerHTML;
    expect(ours).toBe(theirs);
  });
});
