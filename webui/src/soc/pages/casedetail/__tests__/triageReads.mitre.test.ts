/**
 * readTriageMitre (Round 17, critique 2; review): the triage read's MITRE techniques for the
 * Summary's Context module, read defensively. The ids come from the model, so only the
 * technique id grammar passes; a duplicate, a non-array value, a fractional or short total
 * and a tactic that is not a string are each handled, never rendered as they came.
 */
import { describe, expect, it } from 'vitest';

import { readTriageMitre, triageRuleKind } from '../triageReads';

describe('readTriageMitre', () => {
  it('reads ids, corpus names and tactics, and the total', () => {
    expect(
      readTriageMitre({
        mitre: [
          { id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] },
          { id: 'T1505.003', name: 'Web Shell', tactics: ['Persistence'] },
        ],
        mitre_total: 5,
      }),
    ).toEqual({
      techniques: [
        { id: 'T1110', name: 'Brute Force', tactics: ['Credential Access'] },
        { id: 'T1505.003', name: 'Web Shell', tactics: ['Persistence'] },
      ],
      total: 5,
    });
  });

  it('drops an id outside the technique grammar, hostile or lower case, and a duplicate', () => {
    const read = readTriageMitre({
      mitre: [
        { id: '<img src=x onerror=alert(1)>', name: 'Bad', tactics: [] },
        { id: 't1059', name: 'Lower case', tactics: [] },
        { id: 'T1059.1', name: 'Short sub-technique', tactics: [] },
        { id: ' T1059 ', name: 'Command and Scripting Interpreter', tactics: ['Execution'] },
        { id: 'T1059', name: 'Duplicate', tactics: [] },
        { name: 'No id' },
        null,
        'T1003',
      ],
      mitre_total: 1,
    });
    expect(read?.techniques).toEqual([{ id: 'T1059', name: 'Command and Scripting Interpreter', tactics: ['Execution'] }]);
  });

  it('reads no list as null: an older server, null or a value of the wrong shape', () => {
    expect(readTriageMitre({})).toBeNull();
    expect(readTriageMitre({ mitre: null })).toBeNull();
    expect(readTriageMitre({ mitre: 'T1110' })).toBeNull();
    expect(readTriageMitre({ mitre: { id: 'T1110' } })).toBeNull();
    expect(readTriageMitre(null)).toBeNull();
    expect(readTriageMitre('nope')).toBeNull();
    // An empty list is a read: no techniques.
    expect(readTriageMitre({ mitre: [], mitre_total: 0 })).toEqual({ techniques: [], total: 0 });
  });

  it('never reads a total below the list, floors a fractional one, and ignores one that is not a number', () => {
    const two = [
      { id: 'T1110', name: 'Brute Force', tactics: [] },
      { id: 'T1078', name: 'Valid Accounts', tactics: [] },
    ];
    expect(readTriageMitre({ mitre: two, mitre_total: 1 })?.total).toBe(2);
    expect(readTriageMitre({ mitre: two, mitre_total: 6.9 })?.total).toBe(6);
    expect(readTriageMitre({ mitre: two, mitre_total: 'many' })?.total).toBe(2);
    expect(readTriageMitre({ mitre: two })?.total).toBe(2);
  });

  it('keeps only tactics that are words, and a name only when it is a string', () => {
    const read = readTriageMitre({
      mitre: [{ id: 'T1078', name: 42, tactics: ['Persistence', 7, null, '  ', { x: 1 }, 'Initial Access'] }],
    });
    expect(read?.techniques).toEqual([{ id: 'T1078', name: '', tactics: ['Persistence', 'Initial Access'] }]);
    expect(readTriageMitre({ mitre: [{ id: 'T1078', tactics: 'Persistence' }] })?.techniques[0].tactics).toEqual([]);
  });
});

describe('triageRuleKind (Round 19, the integration review DEMO-2)', () => {
  it('reads module or rule and nothing else', () => {
    expect(triageRuleKind({ rule_kind: 'module' })).toBe('module');
    expect(triageRuleKind({ rule_kind: 'rule' })).toBe('rule');
    for (const value of [undefined, null, 'Module', 3, {}]) {
      expect(triageRuleKind({ rule_kind: value })).toBeNull();
    }
    expect(triageRuleKind(null)).toBeNull();
  });
});
