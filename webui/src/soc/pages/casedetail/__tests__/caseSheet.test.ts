/**
 * The case's own side sheets (Round 17 review): what marks one, and the guard that lets the
 * case's keyboard work while one is open while a real modal dialog still blocks it.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { CASE_SHEET_ATTR, CASE_SHEET_PROPS, blockingDialogOpen, inCaseSheet } from '../caseSheet';

function dialog(caseSheet: boolean, state = 'open'): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog');
  el.setAttribute('data-state', state);
  if (caseSheet) el.setAttribute(CASE_SHEET_ATTR, '');
  el.appendChild(document.createElement('button'));
  document.body.appendChild(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('caseSheet', () => {
  it('marks a case sheet with the attribute its props carry', () => {
    expect(CASE_SHEET_PROPS[CASE_SHEET_ATTR]).toBe('');
    expect(typeof CASE_SHEET_PROPS.onWheel).toBe('function');
    expect(typeof CASE_SHEET_PROPS.onTouchMove).toBe('function');
  });

  it('knows a target inside a case sheet', () => {
    const sheet = dialog(true);
    const other = dialog(false);
    expect(inCaseSheet(sheet.querySelector('button'))).toBe(true);
    expect(inCaseSheet(other.querySelector('button'))).toBe(false);
    expect(inCaseSheet(null)).toBe(false);
  });

  it('blocks the keyboard for an open modal dialog only, never for a case sheet or a closed dialog', () => {
    expect(blockingDialogOpen()).toBe(false);
    dialog(true);
    expect(blockingDialogOpen()).toBe(false);
    dialog(false, 'closed');
    expect(blockingDialogOpen()).toBe(false);
    dialog(false);
    expect(blockingDialogOpen()).toBe(true);
  });
});
