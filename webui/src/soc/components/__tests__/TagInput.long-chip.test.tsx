/**
 * Long chips in a TagInput (Round 17: a runbook's Applies when holds rule values of up to
 * 2,560 characters and tags of up to 640). A chip is cut with an ellipsis on screen so the
 * field keeps its width, while its whole value stays in the text a screen reader reads, in
 * the Remove button's name and, for a long value, on hover.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

import { TAG_CHIP_TITLE_FROM, TagInput } from '../TagInput';

expect.extend(toHaveNoViolations);

const LONG = `rule-${'x'.repeat(635)}`;

describe('a long TagInput chip', () => {
  it('is cut on screen and keeps the whole value for reading and on hover', async () => {
    const { container } = render(<TagInput label="Rules" value={['short-rule', LONG]} onChange={vi.fn()} />);
    const chips = Array.from(container.querySelectorAll('[data-tag-chip]'));
    expect(chips).toHaveLength(2);
    const longText = screen.getByText(LONG);
    expect(longText).toHaveClass('truncate', 'max-w-64', 'min-w-0');
    expect(longText).toHaveAttribute('title', LONG);
    expect(longText.closest('li')).toHaveClass('max-w-full', 'min-w-0');
    expect(screen.getByRole('button', { name: `Remove ${LONG}` })).toBeInTheDocument();
    // A short value needs no hover text.
    expect(screen.getByText('short-rule')).not.toHaveAttribute('title');
    expect('short-rule'.length).toBeLessThanOrEqual(TAG_CHIP_TITLE_FROM);
    expect(await axe(container)).toHaveNoViolations();
  });
});
