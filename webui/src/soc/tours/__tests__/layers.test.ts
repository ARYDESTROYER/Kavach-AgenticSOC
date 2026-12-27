import { afterEach, describe, expect, it } from 'vitest';

import { anotherDialogOpen } from '../../onboarding';
import { modalDialogOpen } from '../layers';

afterEach(() => {
  document.body.innerHTML = '';
});

function add(html: string) {
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
}

describe('modalDialogOpen', () => {
  it('is true for a modal dialog, an alert dialog and the palette', () => {
    add('<div role="dialog" data-state="open"></div>');
    expect(modalDialogOpen()).toBe(true);
    document.body.innerHTML = '';
    add('<div role="alertdialog" data-state="open"></div>');
    expect(modalDialogOpen()).toBe(true);
    document.body.innerHTML = '';
    add('<div role="dialog" data-state="open" aria-label="Search"><input role="combobox" /></div>');
    expect(modalDialogOpen()).toBe(true);
  });

  it('is false for a popover, a case sheet, an inspector beside the page, a closed dialog and a tour step', () => {
    add('<div data-radix-popper-content-wrapper><div role="dialog" data-state="open"></div></div>');
    add('<div role="dialog" data-state="open" data-case-sheet=""></div>');
    add('<div role="dialog" data-state="open" data-sheet-modal="false"></div>');
    add('<div role="dialog" data-state="closed"></div>');
    add('<div role="dialog" data-tour-step=""></div>');
    expect(modalDialogOpen()).toBe(false);
    expect(modalDialogOpen(null)).toBe(false);
  });

  it("makes What's new wait for a tour step too", () => {
    add('<div role="dialog" data-tour-step=""></div>');
    expect(modalDialogOpen()).toBe(false);
    expect(anotherDialogOpen()).toBe(true);
  });
});
