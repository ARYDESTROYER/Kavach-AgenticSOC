import { readFileSync } from 'node:fs';
import path from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe, toHaveNoViolations } from 'jest-axe';

import {
  BUILTIN_CONNECTOR_SOURCE_TYPES,
  DESIGN_SYSTEM_CATALOG,
  LoadingGlyph,
  LoadingShape,
  LoadingState,
  SOURCE_MARK_CATALOG,
  SourceMark,
} from '@/design-system';

expect.extend(toHaveNoViolations);

const themeCss = readFileSync(path.resolve(__dirname, '../../styles/theme.css'), 'utf8');

describe('application scroll policy', () => {
  it('prevents native document rubber-banding from moving the application chrome', () => {
    const rootRule = themeCss.match(/html,\s*body,\s*#root\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(rootRule).toContain('height: 100%');
    expect(rootRule).toContain('overscroll-behavior-y: none');
  });
});

describe('LoadingState', () => {
  it('is centered, visibly named, and explicitly reduced-motion safe', () => {
    render(<LoadingState label="Loading cases" description="Preparing the latest records." layout="panel" shape="panel" />);

    const status = screen.getByRole('status', { name: 'Loading cases' });
    const root = status.closest('[data-loading-layout]') as HTMLElement;
    expect(root).toHaveClass('items-center', 'justify-center');
    expect(root).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Loading cases')).toBeVisible();
    expect(root.querySelector('[data-loading-shape="panel"]')).toHaveAttribute('aria-hidden', 'true');

    const ring = screen.getByTestId('console-loading-glyph').querySelector('svg');
    expect(ring).toHaveClass('console-progress-ring');
    expect(ring).toHaveAttribute('data-loading-motion', 'indeterminate-ring');
    expect(ring?.querySelectorAll('[data-loading-arc="true"]')).toHaveLength(1);
    expect(ring?.querySelector('[data-loading-track="true"]')).toBeInTheDocument();
    expect(ring?.querySelector('[data-loading-arc="true"]')).toHaveAttribute(
      'stroke-dasharray',
      '26 74',
    );
    expect(screen.getByTestId('console-loading-glyph').querySelector('span')).toBeNull();
  });

  it('LoadingState draws its frame at once and one ring and its label in a revealed status', () => {
    render(<LoadingState data-testid="box" label="Loading cases" layout="table" shape="rows" />);
    const root = screen.getByTestId('box');
    expect(root).toHaveAttribute('data-loading-presence', 'ring');
    expect(root).toHaveAttribute('data-loading-layout', 'table');
    expect(root).toHaveAttribute('aria-busy', 'true');
    expect(root).not.toHaveAttribute('role');
    expect(root).not.toHaveAttribute('aria-label');
    const statuses = root.querySelectorAll('[data-loading-status]');
    expect(statuses).toHaveLength(1);
    const status = statuses[0] as HTMLElement;
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-label', 'Loading cases');
    expect(status).toHaveClass('loading-reveal');
    expect(status).toHaveTextContent('Loading cases');
    // The frame is the root's own child, outside the status: it draws at once.
    expect(status.querySelector('[data-loading-shape]')).toBeNull();
    expect(root.querySelector(':scope > [data-loading-shape="rows"]')).not.toBeNull();
    // No description line on a first load.
    expect(status.querySelectorAll('p')).toHaveLength(1);
  });

  it('LoadingState presence frame draws only static geometry, hidden from assistive technology', () => {
    render(<LoadingState data-testid="box" label="Loading cases" presence="frame" shape="panel" />);
    const root = screen.getByTestId('box');
    expect(root).toHaveAttribute('aria-hidden', 'true');
    expect(root).toHaveAttribute('data-loading-presence', 'frame');
    expect(root.querySelector('[data-loading-status]')).toBeNull();
    expect(root.querySelector('[data-testid="console-loading-glyph"]')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(root).not.toHaveTextContent('Loading cases');
    expect(root.querySelector('[data-loading-shape="panel"]')).not.toBeNull();
  });

  it('LoadingState reveal false draws at once', () => {
    render(<LoadingState label="Starting" reveal={false} />);
    expect(screen.getByRole('status', { name: 'Starting' })).not.toHaveClass('loading-reveal');
  });

  it('LoadingState startedAt continues the wait', () => {
    const now = Date.now();
    const { rerender } = render(<LoadingState key="a" label="Loading cases" startedAt={now - 80} />);
    let status = screen.getByRole('status', { name: 'Loading cases' });
    expect(status).toHaveAttribute('data-loading-continued', '');
    const elapsed = parseFloat(status.style.getPropertyValue('--loading-elapsed'));
    expect(elapsed).toBeGreaterThanOrEqual(80);
    expect(elapsed).toBeLessThan(200);
    // Still inside the hold: the reveal runs for the time left.
    expect(status).toHaveClass('loading-reveal');
    // A wait already past its hold draws at once.
    rerender(<LoadingState key="b" label="Loading cases" startedAt={now - 900} />);
    status = screen.getByRole('status', { name: 'Loading cases' });
    expect(status).toHaveAttribute('data-loading-continued', '');
    expect(status).not.toHaveClass('loading-reveal');
    expect(parseFloat(status.style.getPropertyValue('--loading-elapsed'))).toBeGreaterThanOrEqual(900);
  });

  it('the status element reads startedAt at its own mount', () => {
    vi.useFakeTimers();
    try {
      const start = Date.now();
      const { rerender } = render(
        <LoadingState data-testid="box" label="Loading the trace" presence="frame" startedAt={start} />,
      );
      vi.advanceTimersByTime(600);
      // The frame takes the ring now: its status mounts and reads 600ms of wait.
      rerender(<LoadingState data-testid="box" label="Loading the trace" presence="ring" startedAt={start} />);
      const status = screen.getByRole('status', { name: 'Loading the trace' });
      expect(parseFloat(status.style.getPropertyValue('--loading-elapsed'))).toBe(600);
      expect(status).not.toHaveClass('loading-reveal');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a status without startedAt never carries --loading-elapsed or data-loading-continued', () => {
    render(<LoadingState label="Loading cases" />);
    const status = screen.getByRole('status', { name: 'Loading cases' });
    expect(status).not.toHaveAttribute('data-loading-continued');
    expect(status.style.getPropertyValue('--loading-elapsed')).toBe('');
    // theme.css resets it for every status that continues no wait.
    expect(themeCss).toMatch(/\[data-loading-status\]:not\(\[data-loading-continued\]\)\s*\{\s*--loading-elapsed:\s*0ms;/);
  });

  it('LoadingGlyph xs is 16px, keeps the ring classes and passes data attributes through', () => {
    render(<LoadingGlyph size="xs" data-live-marker="" />);
    const glyph = screen.getByTestId('console-loading-glyph');
    expect(glyph).toHaveClass('size-4');
    expect(glyph).toHaveAttribute('aria-hidden', 'true');
    expect(glyph).toHaveAttribute('data-live-marker', '');
    expect(glyph.querySelector('svg')).toHaveClass('console-progress-ring');
  });

  it('LoadingShape has no page kind', () => {
    // @ts-expect-error: the page outline lives in the route fallback (Round 21, UIL-D14).
    render(<LoadingShape kind="page" />);
    expect(document.querySelector('[data-loading-shape="page"]')).toBeNull();
  });

  it('has no detectable accessibility violations', async () => {
    const { container } = render(<LoadingState label="Loading source catalog" layout="panel" />);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('keeps ring motion opt-in and preserves Windows forced-color distinction', () => {
    const motionGateStart = themeCss.indexOf('@media (prefers-reduced-motion: no-preference)');
    const motionGateEnd = themeCss.indexOf('/* Thin, subtle scrollbars', motionGateStart);
    const motionGate = themeCss.slice(motionGateStart, motionGateEnd);

    expect(motionGateStart).toBeGreaterThan(-1);
    expect(motionGate).toContain('animation: console-progress-ring-rotate');
    expect(motionGate).toContain('animation: console-progress-ring-dash');

    const forcedColorsStart = themeCss.indexOf('@media (forced-colors: active)', motionGateStart);
    const forcedColors = themeCss.slice(forcedColorsStart, motionGateEnd);
    expect(forcedColorsStart).toBeGreaterThan(-1);
    expect(forcedColors).toContain('forced-color-adjust: none');
    expect(forcedColors).toContain('stroke: GrayText');
    expect(forcedColors).toContain('stroke: Highlight');
  });
});

describe('source-mark catalog', () => {
  it('covers every built-in connector with a unique stable asset and geometry', () => {
    const byType = new Map(SOURCE_MARK_CATALOG.map((mark) => [mark.sourceType, mark]));
    for (const sourceType of BUILTIN_CONNECTOR_SOURCE_TYPES) {
      expect(byType.has(sourceType), `missing ${sourceType}`).toBe(true);
    }

    const ids = SOURCE_MARK_CATALOG.map((mark) => mark.id);
    expect(new Set(ids).size).toBe(ids.length);

    const geometry = SOURCE_MARK_CATALOG.map((mark) =>
      JSON.stringify({
        paths: mark.paths,
        circles: mark.circles,
        rects: mark.rects,
        lines: mark.lines,
      }),
    );
    expect(new Set(geometry).size).toBe(geometry.length);
  });

  it('renders named marks and a deterministic fallback for plugin types', () => {
    const { rerender } = render(<SourceMark sourceType="elasticsearch" />);
    expect(screen.getByRole('img', { name: 'Elasticsearch source' })).toHaveAttribute(
      'data-source-mark',
      'source.elasticsearch.segmented-orbit',
    );

    rerender(<SourceMark sourceType="plugin_acme" label="Acme event stream" />);
    expect(screen.getByRole('img', { name: 'Acme event stream' })).toHaveAttribute(
      'data-source-mark',
      'source.generic.connected-grid',
    );
  });

  it('exposes a JSON-safe catalog without claiming a running MCP transport', () => {
    expect(() => JSON.stringify(DESIGN_SYSTEM_CATALOG)).not.toThrow();
    expect(DESIGN_SYSTEM_CATALOG.futureAgentInterface.transport).toBe('none');
    expect(DESIGN_SYSTEM_CATALOG.components.map((item) => item.id)).toEqual(
      expect.arrayContaining([
        'feedback.loading-state',
        'feedback.loading-glyph',
        'feedback.route-fallback',
        'feedback.region-loading-state',
        'asset.source-mark',
        'surface.card',
        'navigation.tabs',
        'control.segmented',
        'layout.control-bar',
        'layout.filter-bar',
        'data.table',
        'feedback.empty-state',
        'settings.section',
      ]),
    );
  });
});
