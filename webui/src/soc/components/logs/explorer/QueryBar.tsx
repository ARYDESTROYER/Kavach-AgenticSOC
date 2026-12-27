/**
 * Round 19 (EVT SPEC 5.2): the query bar. One line in the identifier face; Enter runs it.
 * 300 ms after typing stops the text is parsed on the server (`POST /parse`, the previous
 * call aborted): its problems underline their exact spans (UTF-16 code units, which is how
 * the input indexes text) through a mirrored layer under the input, and list below it
 * ("Problem: ...", "Note: ..."), each a button that moves the caret to its start; an
 * unknown field offers "Use {name}". A query with a problem does not run: the results of
 * the last query that ran stay, and the bar says which query that was. "Query syntax"
 * opens the cheat sheet. Autocomplete (fields, keywords and values) is offered in a list
 * under the bar; Up and Down move into it, Tab or Enter inserts the chosen one (values
 * through `@/lib/query-text`), Enter with nothing chosen runs the query as typed, Escape
 * closes the list and a second Escape leaves the bar.
 *
 * The query is source-facing text and every server sentence is shown as text (#9).
 */
import * as React from 'react';
import { CircleHelp, Search, X } from 'lucide-react';

import { cn } from '@/lib/cn';
import { conditionText } from '@/lib/query-text';
import { isDroppedLogsError, logsValues, parseLogQuery } from '@/lib/api-logs';
import type { LogFieldCatalog, LogQueryIssue, LogQueryParse } from '@/lib/types-logs';

import { Button } from '@/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import { docsArticleUrl } from '@/lib/docs-url';
import { CONSOLE_RELEASE_IDENTITY } from '@/lib/release';

/** How long typing must stop before the text is parsed. */
export const PARSE_DELAY_MS = 300;
/** How long typing a value must stop before its values are read. */
const VALUES_DELAY_MS = 200;

const CHEAT_SHEET: ReadonlyArray<[string, string]> = [
  ['user.name:alice', 'an exact value (keyword fields compare letter case exactly)'],
  ['message:"failed password"', 'a phrase; quote a value that holds a space, a bracket or a quote'],
  ['event.outcome:(failure OR unknown)', 'any of several values'],
  ['NOT event.outcome:success', 'or -event.outcome:success'],
  ['destination.port >= 1024', '@timestamp > now-15m, network.bytes:[1000 TO *]'],
  ['process.name:power*', 'a pattern (never at the start)'],
  ['@ip:10.40.1.42', 'in any role; @ip.source:10.0.0.0/8; @user, @host, @domain, @hash, @url'],
  ['@level>=high AND @role:alerts', '@source:"Elasticsearch (ECS logs)", @rule:"Port scan"'],
  ['@ip:2001:db8::1', 'and process.executable:"C:\\Windows\\cmd.exe" work as typed'],
];

/** The family glyph of a field (`Aa` text, `K` keyword, `#` number, `IP`, `T` time, `B`). */
export function familyGlyph(family: string | undefined): { glyph: string; word: string } {
  switch (family) {
    case 'text':
      return { glyph: 'Aa', word: 'text' };
    case 'keyword':
    case 'string':
      return { glyph: 'K', word: 'keyword' };
    case 'number':
      return { glyph: '#', word: 'number' };
    case 'ip':
      return { glyph: 'IP', word: 'address' };
    case 'date':
      return { glyph: 'T', word: 'time' };
    case 'boolean':
      return { glyph: 'B', word: 'true or false' };
    default:
      return { glyph: '?', word: 'other' };
  }
}

export interface QueryBarProps {
  value: string;
  onChange: (value: string) => void;
  /** Run the text (only called when the text has no known problem). */
  onSubmit: (value: string) => void;
  /** The latest parse of `value` (or null), lifted so clicks compose against it. */
  parse: LogQueryParse | null;
  onParse: (parse: LogQueryParse | null) => void;
  /** Problems the server sent back for a run (400). */
  runIssues?: LogQueryIssue[] | null;
  /** The query of the results on screen, when it is not the text in the bar. */
  lastRanQ?: string | null;
  catalog?: LogFieldCatalog | null;
  catalogFailed?: boolean;
  /** The run's window, for value suggestions. */
  window?: { from: string; to: string; now_ms: number } | null;
  inputRef?: React.Ref<HTMLInputElement>;
  /** Injectable for tests. */
  parseQuery?: typeof parseLogQuery;
  readValues?: typeof logsValues;
}

interface Suggestion {
  key: string;
  label: string;
  hint?: string;
  glyph?: string;
  /** Replace [start, end) of the text with this. */
  insert: string;
  start: number;
  end: number;
}

/** The word under the caret and whether it is a field position or a value after `field:`. */
export function caretContext(text: string, caret: number): { start: number; word: string; field: string | null } {
  let start = caret;
  while (start > 0 && !/[\s()]/.test(text[start - 1])) start -= 1;
  const word = text.slice(start, caret);
  const colon = word.indexOf(':');
  if (colon > 0) return { start: start + colon + 1, word: word.slice(colon + 1), field: word.slice(0, colon) };
  return { start, word, field: null };
}

export function QueryBar({
  value,
  onChange,
  onSubmit,
  parse,
  onParse,
  runIssues = null,
  lastRanQ = null,
  catalog = null,
  catalogFailed = false,
  window: runWindow = null,
  inputRef,
  parseQuery = parseLogQuery,
  readValues = logsValues,
}: QueryBarProps) {
  const ownRef = React.useRef<HTMLInputElement | null>(null);
  const mirrorRef = React.useRef<HTMLDivElement | null>(null);
  const listId = React.useId();
  const issuesId = React.useId();
  const [blocked, setBlocked] = React.useState(false);
  const [suggestions, setSuggestions] = React.useState<Suggestion[]>([]);
  const [listOpen, setListOpen] = React.useState(false);
  // Nothing is chosen until Up or Down moves into the list, so Enter runs the query as typed.
  const [highlight, setHighlight] = React.useState(-1);
  const [caret, setCaret] = React.useState(value.length);

  const setRefs = (el: HTMLInputElement | null) => {
    ownRef.current = el;
    if (typeof inputRef === 'function') inputRef(el);
    else if (inputRef && typeof inputRef === 'object') (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
  };

  // Parse 300 ms after typing stops; the previous call is aborted.
  React.useEffect(() => {
    if (parse && parse.q === value) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (!value.trim()) {
        onParse({ q: value, ok: true, issues: [], tokens: [], conjuncts: [], top_or: false });
        return;
      }
      parseQuery(value, controller.signal)
        .then((result) => {
          if (!controller.signal.aborted) onParse({ ...result, q: value });
        })
        .catch((error: unknown) => {
          if (!isDroppedLogsError(error, controller.signal)) onParse(null);
        });
    }, PARSE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, parse, onParse, parseQuery]);

  React.useEffect(() => setBlocked(false), [value]);

  const current = parse && parse.q === value ? parse : null;
  const issues = current?.issues ?? runIssues ?? [];
  const errors = issues.filter((i) => (i.severity ?? 'error') === 'error');
  const notes = issues.filter((i) => i.severity === 'warning');

  // Keep the mirrored layer scrolled with the input.
  const syncScroll = () => {
    if (mirrorRef.current && ownRef.current) mirrorRef.current.scrollLeft = ownRef.current.scrollLeft;
  };
  React.useLayoutEffect(syncScroll);

  // Autocomplete: fields and keywords in a field position, values after `field:`.
  const ctx = caretContext(value, caret);
  React.useEffect(() => {
    if (!listOpen) {
      setSuggestions([]);
      return undefined;
    }
    if (ctx.field === null) {
      const needle = ctx.word.toLowerCase();
      const out: Suggestion[] = [];
      if (catalogFailed) {
        setSuggestions([]);
        return undefined;
      }
      if (needle.startsWith('@') || needle === '') {
        for (const v of catalog?.virtual ?? []) {
          const name = String((v as { name?: unknown }).name ?? '');
          if (name && name.toLowerCase().startsWith(needle)) {
            out.push({ key: `v-${name}`, label: name, hint: String((v as { hint?: unknown }).hint ?? ''), insert: `${name}:`, start: ctx.start, end: caret });
          }
        }
      }
      if (!needle.startsWith('@')) {
        for (const f of catalog?.fields ?? []) {
          const path = String((f as { path?: unknown }).path ?? '');
          if (needle && path.toLowerCase().includes(needle)) {
            const fam = familyGlyph(String((f as { family?: unknown }).family ?? ''));
            out.push({ key: `f-${path}`, label: path, glyph: fam.glyph, hint: fam.word, insert: `${path}:`, start: ctx.start, end: caret });
          }
          if (out.length >= 8) break;
        }
      }
      setSuggestions(out.slice(0, 8));
      return undefined;
    }
    // Values of a field: read from the sources (debounced), inserted as a quoted value.
    const field = ctx.field;
    const prefix = ctx.word.replace(/^"/, '');
    if (!runWindow || !field) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      readValues({ q: '', from: runWindow.from, to: runWindow.to, now_ms: runWindow.now_ms, field, prefix, lane: 'values' }, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          const out: Suggestion[] = [];
          for (const item of res.values ?? []) {
            const v = String((item as { value?: unknown }).value ?? '');
            const text = conditionText(field, v);
            if (!text) continue;
            out.push({ key: `val-${v}`, label: v, insert: text.slice(field.length + 1), start: ctx.start, end: caret });
          }
          setSuggestions(out.slice(0, 8));
        })
        .catch((error: unknown) => {
          if (!isDroppedLogsError(error, controller.signal)) setSuggestions([]);
        });
    }, VALUES_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // The context is derived from value and caret.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listOpen, value, caret, catalog, catalogFailed, runWindow?.from, runWindow?.to]);
  React.useEffect(() => setHighlight(-1), [suggestions]);

  const insert = (s: Suggestion) => {
    const next = `${value.slice(0, s.start)}${s.insert}${value.slice(s.end)}`;
    onChange(next);
    const at = s.start + s.insert.length;
    setCaret(at);
    requestAnimationFrame(() => {
      ownRef.current?.setSelectionRange(at, at);
    });
    setListOpen(s.insert.endsWith(':'));
  };

  const submit = () => {
    // The list closes first, so a query's problem lines are never under it.
    setListOpen(false);
    if (current && errors.length) {
      setBlocked(true);
      return;
    }
    onSubmit(value);
  };

  const showList = listOpen && (suggestions.length > 0 || (catalogFailed && ctx.field === null));

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (showList && suggestions.length) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlight((h) => (h + 1) % suggestions.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlight((h) => (h <= 0 ? suggestions.length - 1 : h - 1));
        return;
      }
      // Tab takes the chosen suggestion (or the first); Enter only a chosen one.
      if (event.key === 'Tab' || (event.key === 'Enter' && highlight >= 0)) {
        event.preventDefault();
        insert(suggestions[highlight] ?? suggestions[0]);
        return;
      }
    }
    if (event.key === 'Escape') {
      if (showList || listOpen) {
        event.preventDefault();
        setListOpen(false);
      } else {
        ownRef.current?.blur();
      }
      return;
    }
    if (event.key === 'Enter') {
      if (event.shiftKey) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      submit();
    }
  };

  const moveCaret = (at: number) => {
    const el = ownRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(at, at);
    setCaret(at);
  };

  const applySuggestion = (issue: LogQueryIssue, name: string) => {
    const start = issue.start ?? 0;
    const end = issue.end ?? start;
    onChange(`${value.slice(0, start)}${name}${value.slice(end)}`);
    requestAnimationFrame(() => moveCaret(start + name.length));
  };

  // The mirrored text: plain spans, the error spans underlined.
  const marks = React.useMemo(() => {
    const spans = errors
      .map((i) => [Math.max(0, i.start ?? 0), Math.min(value.length, i.end ?? 0)] as const)
      .filter(([a, b]) => b > a)
      .sort((x, y) => x[0] - y[0]);
    const out: Array<{ text: string; bad: boolean }> = [];
    let at = 0;
    for (const [a, b] of spans) {
      if (a < at) continue;
      if (a > at) out.push({ text: value.slice(at, a), bad: false });
      out.push({ text: value.slice(a, b), bad: true });
      at = b;
    }
    if (at < value.length) out.push({ text: value.slice(at), bad: false });
    return out;
  }, [errors, value]);

  const describedBy = issues.length || blocked ? issuesId : undefined;

  return (
    <div className="min-w-0 space-y-1.5" data-testid="logs-query-bar" data-tour="logs.query-bar">
      <div className="flex min-w-0 items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <label htmlFor={`${listId}-input`} className="sr-only">
            Query
          </label>
          {/* The mirror: same face, padding and scroll as the input, transparent text, so
              only the underlines of the problem spans show through. */}
          <div
            ref={mirrorRef}
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre rounded-md border border-transparent px-3 py-2 pr-9 font-mono text-sm leading-5 text-transparent"
          >
            {marks.map((m, i) =>
              m.bad ? (
                <span key={i} className="underline decoration-critical decoration-wavy decoration-2 underline-offset-4" data-query-issue="">
                  {m.text}
                </span>
              ) : (
                <span key={i}>{m.text}</span>
              ),
            )}
          </div>
          <input
            ref={setRefs}
            id={`${listId}-input`}
            type="text"
            spellCheck={false}
            autoComplete="off"
            data-testid="logs-query"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showList}
            aria-controls={`${listId}-list`}
            aria-activedescendant={showList && highlight >= 0 && suggestions[highlight] ? `${listId}-opt-${highlight}` : undefined}
            aria-invalid={errors.length > 0 || undefined}
            aria-describedby={describedBy}
            placeholder="Search events, for example user.name:alice AND event.outcome:failure"
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              setCaret(e.target.selectionStart ?? e.target.value.length);
              setListOpen(true);
            }}
            onSelect={(e) => setCaret((e.target as HTMLInputElement).selectionStart ?? value.length)}
            onScroll={syncScroll}
            onKeyDown={onKeyDown}
            onBlur={() => setTimeout(() => setListOpen(false), 120)}
            className={cn(
              'relative h-9 w-full rounded-md border border-input bg-transparent px-3 py-2 pr-9 font-mono text-sm leading-5 text-foreground',
              'placeholder:font-sans placeholder:text-muted-foreground',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            )}
          />
          {value ? (
            <button
              type="button"
              aria-label="Clear query"
              onClick={() => {
                onChange('');
                moveCaret(0);
              }}
              className="absolute right-1.5 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          ) : null}
          {showList ? (
            <div
              id={`${listId}-list`}
              role="listbox"
              aria-label="Suggestions"
              className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-md border border-border bg-popover p-1 text-sm shadow-menu"
            >
              {catalogFailed && ctx.field === null ? (
                <div role="option" aria-disabled="true" aria-selected={false} className="px-2 py-1.5 text-muted-foreground">
                  Field names could not be loaded.
                </div>
              ) : null}
              {suggestions.map((s, i) => (
                <div
                  key={s.key}
                  id={`${listId}-opt-${i}`}
                  tabIndex={-1}
                  role="option"
                  aria-selected={i === highlight}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insert(s);
                  }}
                  className={cn(
                    'relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5',
                    i === highlight && 'bg-accent text-accent-foreground shadow-[inset_2px_0_0_0_hsl(var(--ring))]',
                  )}
                >
                  {s.glyph ? (
                    <span className="inline-flex w-6 shrink-0 justify-center font-mono text-2xs text-muted-foreground" title={s.hint}>
                      {s.glyph}
                    </span>
                  ) : null}
                  <span className="min-w-0 truncate font-mono text-xs">{s.label}</span>
                  {s.hint && !s.glyph ? <span className="ml-auto truncate text-xs text-muted-foreground">{s.hint}</span> : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <Button type="button" size="sm" className="h-9 gap-1.5" onClick={submit} aria-label="Search">
          <Search className="size-4" aria-hidden />
          <span className="hidden sm:inline">Search</span>
        </Button>
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="h-9 gap-1.5" aria-label="Query syntax">
              <CircleHelp className="size-4" aria-hidden />
              <span className="hidden lg:inline">Query syntax</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-[min(34rem,calc(100vw-2rem))] p-3"
            data-testid="logs-cheat-sheet"
            aria-labelledby={`${issuesId}-syntax`}
          >
            <p id={`${issuesId}-syntax`} className="mb-2 text-sm font-medium text-foreground">
              Query syntax
            </p>
            <ul className="space-y-1.5 text-xs">
              {CHEAT_SHEET.map(([code, words]) => (
                <li key={code} className="grid grid-cols-[minmax(0,15rem)_minmax(0,1fr)] gap-2">
                  <code className="break-all rounded bg-muted px-1 font-mono text-foreground">{code}</code>
                  <span className="text-muted-foreground">{words}</span>
                </li>
              ))}
            </ul>
            <a href={docsArticleUrl('analyst/logs-search/', CONSOLE_RELEASE_IDENTITY.version)} className="mt-3 inline-block text-xs font-medium text-primary hover:underline">
              More in the Help Center
            </a>
          </PopoverContent>
        </Popover>
      </div>
      {issues.length || blocked || (lastRanQ !== null && lastRanQ !== value && errors.length) ? (
        <div id={issuesId} className="space-y-1 text-xs" data-testid="logs-query-issues">
          {errors.map((issue, i) => (
            <div key={`e-${i}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <button
                type="button"
                onClick={() => moveCaret(issue.start ?? 0)}
                className="rounded-sm text-left text-critical-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {`Problem: ${issue.message}`}
              </button>
              {(issue.suggestions ?? []).slice(0, 3).map((name) => (
                <Button key={name} type="button" variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => applySuggestion(issue, name)}>
                  {`Use ${name}`}
                </Button>
              ))}
            </div>
          ))}
          {notes.map((issue, i) => (
            <button
              key={`w-${i}`}
              type="button"
              onClick={() => moveCaret(issue.start ?? 0)}
              className="block rounded-sm text-left text-muted-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {`Note: ${issue.message}`}
            </button>
          ))}
          {blocked && lastRanQ !== null ? (
            <p className="text-muted-foreground" role="status">
              {`These results are for the last query that ran: ${lastRanQ || 'everything'}`}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default QueryBar;
