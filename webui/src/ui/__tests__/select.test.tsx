/**
 * SelectItem — the highlighted option uses the accent hover/selected token, the
 * same treatment every other menu primitive uses (round-6 ui-theme #49). Was the
 * fainter `bg-muted` (slate-3) which drifted from the documented token authority.
 */
import { describe, it, expect } from 'vitest';
import { act, render } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';

expect.extend(toHaveNoViolations);

describe('SelectItem — accent hover/selected token', () => {
  it('highlights with bg-accent (not bg-muted)', () => {
    const { getAllByRole } = render(
      <Select defaultOpen>
        <SelectTrigger>
          <SelectValue placeholder="pick" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Alpha</SelectItem>
        </SelectContent>
      </Select>,
    );
    const option = getAllByRole('option')[0];
    const tokens = option.className.split(/\s+/).filter(Boolean);
    expect(tokens).toContain('focus:bg-accent');
    expect(tokens).toContain('focus:text-accent-foreground');
    expect(tokens).not.toContain('focus:bg-muted');
    // Round 12 concentric radii: a 6px option inside a 10px list with a 4px (`p-1`)
    // inset (was a squared 3px on both).
    expect(tokens).toContain('rounded-sm');

    const listbox = getAllByRole('listbox')[0];
    const surfaceTokens = listbox.className.split(/\s+/).filter(Boolean);
    expect(surfaceTokens).toContain('rounded-lg');
    expect(surfaceTokens).toContain('bg-popover');
    // A select list is a menu: menu elevation, and it scales out of its trigger — the
    // one popper origin rule in theme.css targets the wrapper Radix renders it in.
    expect(surfaceTokens).toContain('shadow-menu');
    expect(listbox.closest('[data-radix-popper-content-wrapper]')).not.toBeNull();
  });
});

/**
 * Round 19 INT (UIX 1): while a list is open, everything outside it is `inert` beside the
 * `aria-hidden` Radix sets, so axe's `aria-hidden-focus` reads no focusable control in the
 * hidden shell (it detects dialogs as modal, never a listbox). Closing restores the shell,
 * live regions are never made inert, and an element already inert keeps its attribute.
 */
describe('Select: the shell while a list is open', () => {
  function Page({ open, onOpenChange }: { open: boolean; onOpenChange?: (open: boolean) => void }) {
    return (
      <div>
        <div data-testid="shell">
          <button type="button">Elsewhere</button>
          <Select open={open} onOpenChange={onOpenChange}>
            <SelectTrigger aria-label="Group">
              <SelectValue placeholder="pick" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="a">Alpha</SelectItem>
              <SelectItem value="b">Beta</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div data-testid="owned" inert="">
          <button type="button">Owned</button>
        </div>
        <div data-testid="live" aria-live="polite">
          <button type="button">Live</button>
        </div>
      </div>
    );
  }

  it('makes the shell inert while open and restores it on close', () => {
    const { rerender, getByTestId } = render(<Page open />);
    // The shell (with the trigger and another control) is inert; the list is not.
    const shell = getByTestId('shell');
    expect(shell).toHaveAttribute('inert');
    expect(document.querySelector('[role="listbox"]')?.closest('[inert]')).toBeNull();
    rerender(<Page open={false} />);
    expect(shell).not.toHaveAttribute('inert');
    expect(document.querySelector('[inert]:not([data-testid="owned"])')).toBeNull();
    // An element someone else made inert stays inert.
    expect(getByTestId('owned')).toHaveAttribute('inert');
  });

  it('never makes a live region inert', () => {
    const { getByTestId } = render(<Page open />);
    const live = getByTestId('live');
    // Its ancestors are kept (walked into, not marked); the live region itself is untouched.
    expect(live).not.toHaveAttribute('inert');
    expect(live.closest('[inert]')).toBeNull();
  });

  it('has no axe violations while the list is open', async () => {
    render(<Page open />);
    // The whole document, the list's portal included (`region` is a page rule: a component
    // rendered alone has no landmarks). Inside act: the list's popper settles its position
    // while axe reads the page.
    let results: Awaited<ReturnType<typeof axe>> | undefined;
    await act(async () => {
      results = await axe(document.body, { rules: { region: { enabled: false } } });
    });
    expect(results).toHaveNoViolations();
  });
});
