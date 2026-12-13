/**
 * Round 19 review fix CON-10: the case header draws a status the way `CaseStatus` does,
 * glyph plus words, always. The live `open` of every Event activity case has no glyph of its
 * own, so it takes the neutral circle instead of reading as a bare word.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(() => Promise.resolve({})), caseAssign: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock('@/soc/investigations/useAiRun', () => ({
  useAiRun: () => null,
  useAiRunFinished: () => null,
  useAiRunCount: () => 0,
}));

import type { Case } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';
import { caseOutcome } from '@/soc/components/outcome';

import { CaseHeaderMeta } from '../CaseHeaderMeta';

function renderStatus(status: string) {
  const c = {
    case_id: `case-${status}`,
    case_number: 'CASE-000078',
    status,
    origin_role: 'event',
    risk_score: 28,
    severity_band: 'medium',
    created_at: new Date(Date.now() - 26 * 60_000).toISOString(),
  } as unknown as Case;
  return render(
    <TooltipProvider>
      <CaseHeaderMeta
        c={c}
        outcome={caseOutcome(c)}
        users={[]}
        canAssign={false}
        currentUser="probe"
        slaPolicy={null}
        onCaseChange={vi.fn()}
        ownerOpen={false}
        onOwnerOpenChange={vi.fn()}
      />
    </TooltipProvider>,
  );
}

describe('the case header status', () => {
  it('draws the neutral circle with the words for an open Event activity case', () => {
    renderStatus('open');
    const status = screen.getByTestId('case-detail-status');
    expect(status).toHaveTextContent('Open');
    expect(status.querySelector('svg.lucide-circle')).not.toBeNull();
  });

  it('keeps a status its own glyph', () => {
    renderStatus('investigating');
    const status = screen.getByTestId('case-detail-status');
    expect(status.querySelector('svg')).not.toBeNull();
    expect(status.querySelector('svg.lucide-circle')).toBeNull();
  });
});
