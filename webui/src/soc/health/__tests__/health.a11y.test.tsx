/**
 * Health accessibility (HEALTH SPEC 6.13, A46): axe reads 0 on the loaded, error and Demo
 * states, with the `dark` class and without it (jsdom checks structure, names and roles; the
 * colour contrast of the tokens is the design gates' job and the measurement script's).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';

expect.extend(toHaveNoViolations);

const { readMock } = vi.hoisted(() => ({ readMock: vi.fn() }));

vi.mock('@/lib/api-health', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-health')>();
  return { ...actual, getRuntimeHealth: readMock, getHealthSupport: vi.fn() };
});

import { ApiError } from '@/lib/api';
import { TooltipProvider } from '@/ui/tooltip';
import { SettingsSection } from '@/soc/pages/settings/primitives';

import HealthSection from '../HealthSection';
import { demoSample, realSample } from './fixtures';

function renderPage() {
  return render(
    <TooltipProvider>
      <main>
        <SettingsSection title="Health" help="A live reading of this deployment." width="full">
          <HealthSection />
        </SettingsSection>
      </main>
    </TooltipProvider>,
  );
}

// I43: the section draws its figures only once its groups, a second chunk, have loaded. Load
// it once before the file, so a case's one second wait for the verdict never covers its first,
// cold load.
beforeAll(async () => {
  await import('@/soc/health/HealthGroups');
});

describe.each([
  ['light', false],
  ['dark', true],
])('axe in the %s theme (A46)', (_name, dark) => {
  beforeEach(() => {
    document.documentElement.classList.toggle('dark', dark);
    readMock.mockReset();
  });
  afterEach(() => {
    document.documentElement.classList.remove('dark');
  });

  it('the loaded page has no violations', async () => {
    readMock.mockResolvedValue(realSample());
    const { container } = renderPage();
    await screen.findByTestId('health-verdict');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('the Demo page has no violations', async () => {
    readMock.mockResolvedValue(demoSample());
    const { container } = renderPage();
    await screen.findByTestId('health-demo');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('the error state has no violations', async () => {
    readMock.mockRejectedValue(new ApiError(0, 'down'));
    const { container } = renderPage();
    await screen.findByText('Could not read health');
    expect(await axe(container)).toHaveNoViolations();
  });
});
