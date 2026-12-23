/**
 * The Logs table's Source column width (Round 21 UIG2-D16): the widest short name plus the cell
 * chrome, between 132 and 224 px, when the room the other columns leave holds it, else 132 (and
 * 132 when they already overflow). A name is measured as text, never parsed as markup (#9).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  SOURCE_CELL_CHROME,
  SOURCE_COL_MAX,
  SOURCE_COL_MIN,
  estimateCellText,
  measureCellText,
  sourceColumnWidth,
} from '../source-width';

const perChar = (px: number) => (t: string) => t.length * px;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('sourceColumnWidth', () => {
  it('fits the longest name', () => {
    const names = ['Wazuh Manager', 'Splunk Enterprise Security'];
    expect(sourceColumnWidth(names, null, perChar(6))).toBe(Math.ceil(26 * 6 + SOURCE_CELL_CHROME));
  });

  it('never below 132 or above 224', () => {
    expect(sourceColumnWidth(['Syslog'], null, perChar(6))).toBe(SOURCE_COL_MIN);
    expect(sourceColumnWidth(['x'.repeat(80)], null, perChar(6))).toBe(SOURCE_COL_MAX);
    expect(sourceColumnWidth([], null, perChar(6))).toBe(SOURCE_COL_MIN);
  });

  it('never more than the room left, and 132 when there is none', () => {
    const names = ['x'.repeat(80)];
    expect(sourceColumnWidth(names, 40, perChar(6))).toBe(SOURCE_COL_MIN);
    expect(sourceColumnWidth(names, -300, perChar(6))).toBe(SOURCE_COL_MIN);
    expect(sourceColumnWidth(names, 400, perChar(6))).toBe(SOURCE_COL_MAX);
  });

  it('grows only to a width the room holds whole, else stays at 132 and leaves Message the room', () => {
    // "Splunk Enterprise Security": 26 characters at 6 px, 202 px with the chrome.
    const names = ['Splunk Enterprise Security'];
    const wanted = Math.ceil(26 * 6 + SOURCE_CELL_CHROME);
    expect(sourceColumnWidth(names, wanted, perChar(6))).toBe(wanted);
    expect(sourceColumnWidth(names, wanted + 0.9, perChar(6))).toBe(wanted);
    // A column that would still cut the name takes nothing from Message.
    expect(sourceColumnWidth(names, wanted - 1, perChar(6))).toBe(SOURCE_COL_MIN);
    expect(sourceColumnWidth(['x'.repeat(80)], 180, perChar(6))).toBe(SOURCE_COL_MIN);
  });

  it('falls back to the estimate without a canvas or with a zero measure', () => {
    // jsdom's canvas stub measures 0 (src/test/setup.ts): the measure says it cannot.
    expect(measureCellText('Wazuh Manager', '12px Inter')).toBeNull();
    const measure = (t: string) => measureCellText(t, '12px Inter') ?? estimateCellText(t, 12);
    expect(sourceColumnWidth(['Splunk Enterprise Security'], null, measure)).toBe(Math.ceil(26 * 6.6 + SOURCE_CELL_CHROME));
  });

  it('the estimate scales with the font size', () => {
    expect(estimateCellText('abcd', 12)).toBeCloseTo(26.4);
    expect(estimateCellText('abcd', 24)).toBeCloseTo(52.8);
    expect(estimateCellText('abcd', Number.NaN)).toBeCloseTo(26.4);
  });

  it('a name with markup is measured as text', () => {
    const seen: string[] = [];
    const measure = (t: string) => {
      seen.push(t);
      return t.length * 6;
    };
    sourceColumnWidth(['<b>Prod</b>'], null, measure);
    expect(seen).toEqual(['<b>Prod</b>']);
    expect(document.querySelector('b')).toBeNull();
  });
});
