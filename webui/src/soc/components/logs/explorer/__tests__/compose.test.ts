/**
 * Round 19 (EVT SPEC 5.2a): composing a clicked filter into the query on the server's
 * conjuncts. The parses below are what `POST /parse` answers for each text (spans in UTF-16
 * code units, a leading NOT or - inside the span).
 */
import { describe, expect, it } from 'vitest';

import type { LogQueryConjunct, LogQueryParse } from '@/lib/types-logs';

import { addCondition, addText, conjunctAt, removeConjunct } from '../compose';

const p = (q: string, conjuncts: LogQueryConjunct[], top_or = false): LogQueryParse => ({ q, ok: true, conjuncts, top_or });

describe('addCondition', () => {
  it('starts an empty query with the condition', () => {
    expect(addCondition('', null, 'event.outcome', 'failure', 'for')).toEqual({ kind: 'changed', text: 'event.outcome:"failure"' });
    expect(addCondition('   ', null, 'user.name', 'svc_backup', 'out')).toEqual({ kind: 'changed', text: 'NOT user.name:"svc_backup"' });
  });

  it('brackets an OR query first, and joins an AND query plainly', () => {
    expect(addCondition('a OR b', p('a OR b', [], true), 'x', 'y', 'for')).toEqual({ kind: 'changed', text: '(a OR b) AND x:"y"' });
    expect(addCondition('a b', p('a b', [{ start: 0, end: 1 }, { start: 2, end: 3 }]), 'x', 'y', 'for')).toEqual({
      kind: 'changed',
      text: 'a b AND x:"y"',
    });
    // A lowercase `or` the server warned about reads as a top OR.
    expect(addCondition('a or b', p('a or b', [], true), 'x', 'y', 'for')).toEqual({ kind: 'changed', text: '(a or b) AND x:"y"' });
  });

  it('changes nothing for a repeat, and replaces the opposite twin', () => {
    const q = 'event.outcome:"failure" AND host.name:"ws-0142"';
    const parse = p(q, [
      { start: 0, end: 23, field: 'event.outcome', value: 'failure' },
      { start: 28, end: 47, field: 'host.name', value: 'ws-0142' },
    ]);
    expect(addCondition(q, parse, 'event.outcome', 'failure', 'for')).toEqual({ kind: 'unchanged' });
    expect(addCondition(q, parse, 'event.outcome', 'failure', 'out')).toEqual({
      kind: 'changed',
      text: 'NOT event.outcome:"failure" AND host.name:"ws-0142"',
    });
    const negated = 'NOT user.name:"svc_backup"';
    expect(
      addCondition(negated, p(negated, [{ start: 0, end: 26, negated: true, field: 'user.name', value: 'svc_backup' }]), 'user.name', 'svc_backup', 'for'),
    ).toEqual({ kind: 'changed', text: 'user.name:"svc_backup"' });
  });

  it('refuses a value the serialiser cannot write', () => {
    expect(addCondition('a', null, 'message', 'line\nbreak', 'for')).toEqual({ kind: 'refused' });
  });

  it('adds an exists condition as text', () => {
    expect(addText('a', p('a', [{ start: 0, end: 1 }]), 'process.name:*')).toEqual({ kind: 'changed', text: 'a AND process.name:*' });
  });
});

describe('removeConjunct', () => {
  const q = 'a AND b AND c';
  const parse = p(q, [
    { start: 0, end: 1 },
    { start: 6, end: 7 },
    { start: 12, end: 13 },
  ]);
  it('removes the first, a middle, the last and the only term with its joining operator', () => {
    expect(removeConjunct(q, parse, 0)).toBe('b AND c');
    expect(removeConjunct(q, parse, 1)).toBe('a AND c');
    expect(removeConjunct(q, parse, 2)).toBe('a AND b');
    expect(removeConjunct('a', p('a', [{ start: 0, end: 1 }]), 0)).toBe('');
  });

  it('removes a term written by adjacency, and a negated term with its NOT', () => {
    expect(removeConjunct('a b c', p('a b c', [{ start: 0, end: 1 }, { start: 2, end: 3 }, { start: 4, end: 5 }]), 1)).toBe('a c');
    const neg = 'NOT a AND b';
    expect(removeConjunct(neg, p(neg, [{ start: 0, end: 5, negated: true }, { start: 10, end: 11 }]), 0)).toBe('b');
  });

  it('keeps UTF-16 spans after an emoji', () => {
    const text = 'message:"🙂" AND @ip:"10.0.0.1"';
    // The emoji is two code units, so the second term starts at 17.
    const parse = p(text, [
      { start: 0, end: 12, field: 'message', value: '🙂' },
      { start: 17, end: 31, field: '@ip', value: '10.0.0.1' },
    ]);
    expect(removeConjunct(text, parse, 1)).toBe('message:"🙂"');
    expect(conjunctAt(parse, 17, 31)).toBe(1);
    expect(addCondition(text, parse, '@ip', '10.0.0.1', 'out')).toEqual({ kind: 'changed', text: 'message:"🙂" AND NOT @ip:"10.0.0.1"' });
  });

  it('leaves the text alone when the parse is for another text', () => {
    expect(removeConjunct('x AND y', parse, 0)).toBe('x AND y');
  });
});
