/**
 * Round 19 review DEMO-8: a log read's row (case Evidence, View event) shown with the
 * event's own rule name links the rule identity the case counts by, unless that value is
 * only the module that logged the event.
 */
import { describe, expect, it } from 'vitest';

import { eventRowFromLogRow } from '../event-fields';

const base = { id: 'e1', ts: '2026-12-13T02:58:04Z', source_id: 'demo-splunk' };

describe('eventRowFromLogRow rule', () => {
  it('links the identity behind a shown rule name', () => {
    const row = eventRowFromLogRow({ ...base, rule: 'LP-ES-RISK-1001', _raw: { rule: { name: 'Phishing then account takeover' } } });
    expect(row.rule).toBe('Phishing then account takeover');
    expect(row.rule_kind).toBe('name');
    expect(row.rule_id).toBe('LP-ES-RISK-1001');
  });

  it('never links the module that logged the event', () => {
    const row = eventRowFromLogRow({
      ...base,
      rule: 'endpoint',
      _raw: { rule: { name: 'Suspicious PowerShell' }, event: { module: 'endpoint' } },
    });
    expect(row.rule).toBe('Suspicious PowerShell');
    expect(row.rule_id).toBeUndefined();
  });

  it('shows the identity itself when the event has no rule name', () => {
    const row = eventRowFromLogRow({ ...base, rule: 'LP-ES-RISK-1001', _raw: {} });
    expect(row.rule).toBe('LP-ES-RISK-1001');
    expect(row.rule_id).toBeUndefined();
  });
});
