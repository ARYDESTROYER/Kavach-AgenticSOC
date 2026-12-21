/**
 * The answer's lead (Round 20 CHATUI D31, A42). Pure (`lead.ts`) and through ChatMarkdown:
 * a first paragraph of at most 280 characters renders at `text-xl leading-7 font-normal`
 * (the embed's `text-md leading-6`); none when the prose begins with a heading, a list, a
 * table, a code block or a quote, or for a host that offers none (a Brief, a note); while
 * streaming, a first paragraph that passes 280 characters switches to the body size once and
 * never back; a restored answer is decided once.
 */
import { createElement } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ChatMarkdown, LEAD_CLASS, parseChatMarkdown } from '../ChatMarkdown';
import { LEAD_MAX_CHARS, LeadLatch, hasLead, inlineTextLength, leadTooLong } from '../lead';

const md = (text: string) => parseChatMarkdown(text);
const words = (n: number) => 'x'.repeat(n);

describe('lead.ts (A42)', () => {
  it('reads a first paragraph of at most 280 characters as the lead', () => {
    expect(LEAD_MAX_CHARS).toBe(280);
    expect(hasLead(md(`${words(280)}\n\nMore.`))).toBe(true);
    expect(hasLead(md(words(281)))).toBe(false);
    expect(leadTooLong(md(words(281)))).toBe(true);
  });

  it('counts the rendered text: emphasis and inline code in, citation markers out', () => {
    const [first] = md('Five **failed** logins from `10.0.0.5` [D1].');
    expect(first.type).toBe('paragraph');
    if (first.type !== 'paragraph') return;
    expect(inlineTextLength(first.inline)).toBe('Five failed logins from 10.0.0.5 .'.length);
  });

  it.each([
    ['a heading', '## Summary\n\nFive failed logins.'],
    ['a list', '- one\n- two'],
    ['a table', '| a | b |\n|---|---|\n| 1 | 2 |'],
    ['a code block', '```\nquery\n```'],
    ['a quote', '> quoted'],
  ])('has no lead when the prose begins with %s', (_name, text) => {
    expect(hasLead(md(text))).toBe(false);
  });

  it('latches off once a streaming first paragraph passes 280 characters, and never back', () => {
    const latch = new LeadLatch();
    expect(latch.decide(md(words(100)), true)).toBe(true);
    expect(latch.decide(md(words(300)), true)).toBe(false);
    // The text shrinking back (a rewrite) does not bring it back.
    expect(latch.decide(md(words(100)), true)).toBe(false);
    expect(latch.decide(md(words(100)), false)).toBe(false);
  });

  it('decides a restored answer once from its saved text', () => {
    expect(new LeadLatch().decide(md(`${words(120)}\n\nBody.`), false)).toBe(true);
    expect(new LeadLatch().decide(md(words(400)), false)).toBe(false);
  });
});

describe('ChatMarkdown draws the lead (A42)', () => {
  const show = (text: string, lead: keyof typeof LEAD_CLASS | null, streaming = false) =>
    render(createElement(ChatMarkdown, { text, variant: 'answer', lead, streaming }));

  it('sets the Workspace lead at 18/28 and leaves the rest at the body size', () => {
    show('Five failed logins came from one address.\n\nThe rest of the answer.', 'workspace');
    const lead = document.querySelector('[data-chat-lead]') as HTMLElement;
    expect(lead.tagName).toBe('P');
    expect(lead).toHaveClass('text-xl', 'leading-7', 'font-normal');
    expect(lead).toHaveTextContent('Five failed logins came from one address.');
    expect(document.querySelectorAll('[data-chat-lead]')).toHaveLength(1);
    expect(screen.getByText('The rest of the answer.')).not.toHaveAttribute('data-chat-lead');
  });

  it('sets the embed’s lead at text-md leading-6', () => {
    show('Five failed logins.', 'compact');
    expect(document.querySelector('[data-chat-lead]')).toHaveClass('text-md', 'leading-6');
  });

  it('draws no lead for a host that offers none (a Brief, a note) or a long first paragraph', () => {
    show('Five failed logins.', null);
    expect(document.querySelector('[data-chat-lead]')).toBeNull();
  });

  it('switches a streaming lead to the body size once it passes 280 characters', () => {
    const { rerender } = show(words(200), 'workspace', true);
    expect(document.querySelector('[data-chat-lead]')).not.toBeNull();
    rerender(createElement(ChatMarkdown, { text: words(300), variant: 'answer', lead: 'workspace', streaming: true }));
    expect(document.querySelector('[data-chat-lead]')).toBeNull();
    rerender(createElement(ChatMarkdown, { text: `${words(300)}\n\nDone.`, variant: 'answer', lead: 'workspace', streaming: false }));
    expect(document.querySelector('[data-chat-lead]')).toBeNull();
  });
});
