/**
 * `WidgetGrid` in edit mode, by keyboard (Round 5 / G7, CD3): arrow keys on a widget's drag
 * grip call `onMove`, and so does the explicit "Move left" button (WCAG 2.5.7).
 *
 * I57: this case was in `dashboard-widget-grid.test.tsx`, whose edit case checks that edit
 * mode is what first loads react-grid-layout. With the cases shuffled this one could run
 * before it and load the library first, so it has its own file.
 *
 * The widget bodies read shared data from `DashboardDataProvider`; the data calls are
 * mocked offline (as in `dashboard-widget-grid.test.tsx`).
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('react-grid-layout', () => {
  const React = require('react');
  return {
    GridLayout: ({ children }: { children: React.ReactNode }) => (
      React.createElement('div', { 'data-testid': 'rgl-mock' }, children)
    ),
    useContainerWidth: () => ({
      width: 1200,
      mounted: true,
      containerRef: { current: null },
      measureWidth: () => {},
    }),
  };
});
// The RGL CSS the lazy chunk imports: stub so the import resolves under vitest.
vi.mock('react-grid-layout/css/styles.css', () => ({}));
vi.mock('react-resizable/css/styles.css', () => ({}));

const { fetchPostureMock, fetchMitreMock } = vi.hoisted(() => ({
  fetchPostureMock: vi.fn(),
  fetchMitreMock: vi.fn(),
}));
vi.mock('../pages/Metrics.posture.api', async () => {
  const actual = await vi.importActual<typeof import('../pages/Metrics.posture.api')>(
    '../pages/Metrics.posture.api',
  );
  return { ...actual, fetchPosture: fetchPostureMock, fetchMitreCoverage: fetchMitreMock };
});
const apiMocks = vi.hoisted(() => ({
  getMetrics: vi.fn(),
  listCases: vi.fn(),
  standup: vi.fn(),
  get: vi.fn(),
  usageSummary: vi.fn(),
}));
vi.mock('@/lib/api', async (orig) => ({ ...(await orig<typeof import('@/lib/api')>()), api: apiMocks }));
const { breakdownMock } = vi.hoisted(() => ({ breakdownMock: vi.fn() }));
vi.mock('@/lib/api-dashboards', async (orig) => ({
  ...(await orig<typeof import('@/lib/api-dashboards')>()),
  getMetricsBreakdown: breakdownMock,
}));

import { WidgetGrid, type WidgetEditActions } from '@/soc/dashboard/WidgetGrid';
import { DashboardDataProvider } from '@/soc/dashboard/DashboardDataProvider';
import type { DashboardWidget } from '@/lib/types';

import { OPEN_BY_VERDICT, USAGE } from '../dashboard/__tests__/dashboard-fixtures';
import { editableGridLoaded, loadWidgetBodies } from '../dashboard/__tests__/widget-chunks';

const WIDGETS: DashboardWidget[] = [
  { i: 'a', type: 'kpi.needs_human', x: 0, y: 0, w: 3, h: 3, options: {} } as unknown as DashboardWidget,
];

const noopActions: WidgetEditActions = {
  onConfigure: vi.fn(),
  onDuplicate: vi.fn(),
  onRemove: vi.fn(),
  onMove: vi.fn(),
  onResize: vi.fn(),
};

function renderGrid(ui: React.ReactNode) {
  return render(<DashboardDataProvider>{ui}</DashboardDataProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.getMetrics.mockResolvedValue({
    total_cases: 5,
    open_cases: 2,
    needs_human_cases: 1,
    cost: { total_cost: 1.23, currency: 'USD', call_count: 7 },
  });
  apiMocks.listCases.mockResolvedValue({ cases: [], total: 0 });
  apiMocks.standup.mockResolvedValue({ enabled: false });
  apiMocks.get.mockResolvedValue({ sources: [] });
  apiMocks.usageSummary.mockResolvedValue(USAGE);
  breakdownMock.mockResolvedValue(OPEN_BY_VERDICT);
  fetchPostureMock.mockResolvedValue({ window_hours: 168, lifecycle: {}, quality: {}, aging: {}, sla: {} });
  fetchMitreMock.mockResolvedValue({ by_tactic: {}, top_techniques: [], covered_techniques: 0, total_techniques: 0 });
});

// I43: the widget bodies are lazy chunks; load them once before the file (see widget-chunks.ts).
beforeAll(async () => {
  await loadWidgetBodies();
});

describe('WidgetGrid: EDIT mode by keyboard', () => {
  it('KEYBOARD MOVE: arrow keys on a widget grip call onMove (WCAG 2.5.7)', async () => {
    const onMove = vi.fn();
    renderGrid(
      <WidgetGrid
        widgets={[WIDGETS[0]]}
        editing
        onLayoutChange={vi.fn()}
        editActions={{ ...noopActions, onMove }}
      />,
    );
    await editableGridLoaded();
    await waitFor(() => expect(screen.getByTestId('rgl-mock')).toBeInTheDocument());

    // The drag grip is a focusable button; arrow keys move the widget.
    const grip = await screen.findByLabelText(/Move or resize/i);
    fireEvent.keyDown(grip, { key: 'ArrowRight' });
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ i: 'a' }), 'right');

    // Explicit non-drag "Move left" button also works.
    fireEvent.click(screen.getByLabelText('Move left'));
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ i: 'a' }), 'left');
  });
});
