/**
 * Round 19 (EVT SPEC 5.2): the query bar. Parse 300 ms after typing stops; problems
 * underline their UTF-16 spans and list below the bar; Enter runs (Shift+Enter does not);
 * autocomplete lists fields and keywords, Up/Down choose, Tab or Enter insert, Escape closes
 * the list and a second Escape leaves the bar; a failed catalog shows one row.
 */
import * as React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { LogFieldCatalog, LogQueryParse } from '@/lib/types-logs';

import { PARSE_DELAY_MS, QueryBar, caretContext, familyGlyph } from '../QueryBar';

const CATALOG: LogFieldCatalog = {
  fields: [
    { path: 'event.outcome', family: 'keyword' },
    { path: 'event.action', family: 'keyword' },
    { path: 'destination.port', family: 'number' },
  ],
  virtual: [{ name: '@ip', hint: 'An address or a network, in any role' }],
  common: [],
};

function Harness(props: Partial<React.ComponentProps<typeof QueryBar>> & { initial?: string }) {
  const [value, setValue] = React.useState(props.initial ?? '');
  const [parse, setParse] = React.useState<LogQueryParse | null>(null);
  return (
    <QueryBar
      value={value}
      onChange={setValue}
      onSubmit={props.onSubmit ?? vi.fn()}
      parse={parse}
      onParse={setParse}
      catalog={props.catalog ?? CATALOG}
      catalogFailed={props.catalogFailed}
      parseQuery={props.parseQuery ?? (async (q) => ({ q, ok: true, issues: [] }))}
      readValues={props.readValues}
      window={{ from: 'a', to: 'b', now_ms: 1 }}
    />
  );
}

describe('QueryBar', () => {
  it('parses after typing stops and underlines the problem at its UTF-16 span', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // An emoji (two UTF-16 code units) before the problem.
    const text = 'message:"🙂" AND event.outcom:failure';
    const parseQuery = vi.fn(async (q: string) => ({
      q,
      ok: false,
      issues: [
        { code: 'unknown_field', message: 'No source in this search has a field named "event.outcom".', start: 17, end: 29, severity: 'error' as const },
        { code: 'python_match', message: 'A note.', start: 0, end: 0, severity: 'warning' as const },
      ],
    }));
    render(<Harness parseQuery={parseQuery} />);
    fireEvent.change(screen.getByTestId('logs-query'), { target: { value: text } });
    expect(parseQuery).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(PARSE_DELAY_MS + 10);
    });
    await waitFor(() => expect(parseQuery).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/^Problem: No source in this search/)).toBeInTheDocument();
    expect(screen.getByText('Note: A note.')).toBeInTheDocument();
    const marked = document.querySelector('[data-query-issue]');
    expect(marked?.textContent).toBe('event.outcom');
    expect(screen.getByTestId('logs-query')).toHaveAttribute('aria-invalid', 'true');
    vi.useRealTimers();
  });

  it('runs on Enter, not on Shift+Enter', () => {
    const onSubmit = vi.fn();
    render(<Harness initial="host.name:x" onSubmit={onSubmit} />);
    const input = screen.getByTestId('logs-query');
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('host.name:x');
  });

  it('lists fields, inserts the chosen one, and closes on Escape then leaves on a second', () => {
    render(<Harness />);
    const input = screen.getByTestId('logs-query') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: 'event', selectionStart: 5 } });
    const list = screen.getByRole('listbox', { name: 'Suggestions' });
    expect(list).toHaveTextContent('event.outcome');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('event.outcome:');
    fireEvent.change(input, { target: { value: 'event.outcome:x AND event' } });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.activeElement).not.toBe(input);
  });

  it('offers the keywords after @ and says when field names could not be loaded', () => {
    const { unmount } = render(<Harness />);
    const input = screen.getByTestId('logs-query');
    fireEvent.change(input, { target: { value: '@' } });
    expect(screen.getByRole('listbox')).toHaveTextContent('@ip');
    unmount();
    render(<Harness catalogFailed catalog={null} />);
    fireEvent.change(screen.getByTestId('logs-query'), { target: { value: 'ev' } });
    expect(screen.getByRole('option', { name: 'Field names could not be loaded.' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('reads the caret context and names a type glyph', () => {
    expect(caretContext('a AND user.name:al', 18)).toEqual({ start: 16, word: 'al', field: 'user.name' });
    expect(caretContext('(even', 5)).toEqual({ start: 1, word: 'even', field: null });
    expect(familyGlyph('ip')).toEqual({ glyph: 'IP', word: 'address' });
    expect(familyGlyph('conflict').glyph).toBe('?');
  });

  it('closes the suggestions on Enter so the problem lines show (RC-11)', () => {
    const onSubmit = vi.fn();
    render(
      <Harness
        initial=""
        onSubmit={onSubmit}
        parseQuery={async (q) => ({ q, ok: false, issues: [{ code: 'unclosed_paren', message: 'A ( is not closed.', start: 0, end: 1, severity: 'error' as const }] })}
      />,
    );
    const input = screen.getByTestId('logs-query') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: 'event', selectionStart: 5 } });
    expect(screen.getByRole('listbox', { name: 'Suggestions' })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

