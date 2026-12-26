import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SetupHelpText, setupHelpBlocks } from '../SetupHelpText';

describe('SetupHelpText (KGD-D7, SPEC 5.9.3)', () => {
  it('groups numbered lines into one ordered list with the two marks', () => {
    const { container } = render(
      <SetupHelpText text={'1. Fill in **Elasticsearch URL**.\n2. Paste `encoded`.\n\n3. Select **Test connection**.'} />,
    );
    const lists = container.querySelectorAll('ol');
    expect(lists).toHaveLength(1);
    expect(lists[0].querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByText('Elasticsearch URL').tagName).toBe('STRONG');
    expect(screen.getByText('encoded').tagName).toBe('CODE');
  });

  it('strips a leading heading mark and keeps other lines as paragraphs', () => {
    const blocks = setupHelpBlocks('## Connect\nRead first.\n1. Step one');
    expect(blocks).toEqual([
      { kind: 'para', text: 'Connect' },
      { kind: 'para', text: 'Read first.' },
      { kind: 'list', start: 1, items: ['Step one'] },
    ]);
  });

  it('shows a Markdown link, a script tag, a bold tag and an unbalanced mark as text', () => {
    const text = '1. See [docs](https://example.com) <script>alert(1)</script> <b>bold</b> **open';
    const { container } = render(<SetupHelpText text={text} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('strong')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
    expect(container.textContent).toContain('[docs](https://example.com)');
  });

  it('renders nothing without text', () => {
    const { container } = render(<SetupHelpText text={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
