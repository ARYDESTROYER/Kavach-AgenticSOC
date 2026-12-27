/**
 * The release badge's accessible name holds its visible channel word (Round 21, UIG2 15.3 and
 * SIGNOFF S16). The version stays visible at every width and the channel keeps its 360px rule;
 * only the name changes, so the words on the chip are always in its name (WCAG 2.5.3).
 */
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() }, Toaster: () => null }));
vi.mock('@/lib/api', () => ({ api: {}, ApiError: class ApiError extends Error {} }));
vi.mock('@/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => children,
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({ children }: { children: ReactNode }) => children,
  TooltipContent: () => null,
}));

import { ReleaseBadge } from '@/soc/AppShell';
import type { ReleaseIdentity } from '@/lib/release';

const testing: ReleaseIdentity = {
  version: '0.2.2',
  channel: 'testing',
  commitSha: 'abc123',
  buildTime: '2026-12-22T10:00:00Z',
};

describe('ReleaseBadge name (UIG2 15.3)', () => {
  it('the accessible name holds the version and the channel, comma-joined', () => {
    render(<ReleaseBadge consoleIdentity={testing} />);
    expect(screen.getByTestId('release-badge')).toHaveAccessibleName(
      'Agentic SOC v0.2.2, Testing, Pre-release integration build',
    );
  });

  it('a Stable build names Stable', () => {
    render(<ReleaseBadge consoleIdentity={{ ...testing, channel: 'stable' }} />);
    expect(screen.getByTestId('release-badge')).toHaveAccessibleName(
      'Agentic SOC v0.2.2, Stable, Stable main build',
    );
  });

  it('the version stays visible at every width and the channel keeps its 360px rule', () => {
    render(<ReleaseBadge consoleIdentity={testing} />);
    const badge = screen.getByTestId('release-badge');
    const spans = Array.from(badge.querySelectorAll(':scope > span'));
    expect(spans[0]).toHaveTextContent('v0.2.2');
    expect(spans[0].className).toBe('');
    expect(badge.querySelector('.min-\\[360px\\]\\:inline:not([aria-hidden])')).toHaveTextContent('Testing');
  });

  it('a mismatch still says so after the channel', () => {
    render(
      <ReleaseBadge
        consoleIdentity={{ ...testing, channel: 'stable' }}
        buildInfo={{
          service: 'tlsoc-agentic-triage',
          version: '0.2.2',
          release_channel: 'testing',
          commit_sha: 'different',
          build_time: '2026-12-22T10:01:00Z',
          state_backend: 'postgres',
          ocsf_version: '1.4.0',
        }}
      />,
    );
    const name = screen.getByTestId('release-badge').getAttribute('aria-label') ?? '';
    expect(name).toMatch(/^Agentic SOC v0\.2\.2, Testing, Pre-release integration build, build identity mismatch/);
  });
});
