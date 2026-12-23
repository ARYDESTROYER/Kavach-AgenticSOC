/**
 * Round 21 (UIG2-D13, SPEC 5.8): Settings caps a form section's groups at 44rem, not its chrome.
 * The section and its title row ("Ask about this" on its end) span the column, so the title row,
 * the view-only notice, the save bar and the save note share one right edge in every section.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { SettingsSection, SettingsSectionContext } from '../primitives';
import { SETTINGS_FORM_MAX_WIDTH, StickySaveBar } from '@/soc/components/SettingsGrid';

const groupsOf = (region: HTMLElement) => region.querySelector('[data-settings-groups]') as HTMLElement;

describe('Settings chrome', () => {
  it("a form section's title row spans the column and its groups keep 44rem", () => {
    render(
      <SettingsSection title="Chat assistant">
        <p>rows</p>
      </SettingsSection>,
    );
    const region = screen.getByRole('region', { name: 'Chat assistant' });
    expect(region.className).not.toMatch(/max-w-/);
    const title = region.querySelector('[data-settings-section-title]') as HTMLElement;
    expect(title.className).not.toMatch(/max-w-/);
    expect(title.nextElementSibling).toBe(groupsOf(region));
    expect(groupsOf(region)).toHaveClass(SETTINGS_FORM_MAX_WIDTH);
    expect(SETTINGS_FORM_MAX_WIDTH).toBe('max-w-[44rem]');
  });

  it('a table section spans the column', () => {
    render(
      <SettingsSection title="Users" width="full">
        <p>table</p>
      </SettingsSection>,
    );
    const region = screen.getByRole('region', { name: 'Users' });
    expect(region.className).not.toMatch(/max-w-/);
    expect(groupsOf(region).className).not.toMatch(/max-w-/);
  });

  it('the view-only notice, the save bar and the save note carry no form cap', () => {
    render(<StickySaveBar visible onSave={() => {}} onDiscard={() => {}} />);
    expect(screen.getByRole('region', { name: 'Unsaved changes' }).className).not.toMatch(/max-w-\[44rem\]/);
    // The page passes the bar no width and caps neither the notice nor the note (source check:
    // the page renders them only with live grants, which settings.render.test.tsx covers).
    const page = readFileSync(path.resolve(__dirname, '..', '..', 'Settings.tsx'), 'utf8');
    expect(page).not.toMatch(/SETTINGS_FORM_MAX_WIDTH/);
    expect(page).not.toMatch(/saveWidth/);
    expect(page).toMatch(/className="mb-6 xl:mb-8"\s+data-testid="settings-view-only"/);
  });

  it('data-settings-section keeps form and full', () => {
    const { rerender } = render(
      <SettingsSection title="Profile">
        <p>rows</p>
      </SettingsSection>,
    );
    expect(screen.getByRole('region', { name: 'Profile' })).toHaveAttribute('data-settings-section', 'form');
    rerender(
      <SettingsSectionContext.Provider value={{ width: 'full' }}>
        <SettingsSection title="Profile">
          <p>rows</p>
        </SettingsSection>
      </SettingsSectionContext.Provider>,
    );
    expect(screen.getByRole('region', { name: 'Profile' })).toHaveAttribute('data-settings-section', 'full');
  });
});
