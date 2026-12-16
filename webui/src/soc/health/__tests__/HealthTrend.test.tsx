/**
 * HealthTrend (HEALTH SPEC 6.6): a named image with a visible max label; gaps break the line;
 * bars stack failures; fewer than three points read "Collecting since".
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { HealthTrend, lineSegments } from '../HealthTrend';
import { formatBytes } from '../format';

const MB = 1024 ** 2;

describe('HealthTrend', () => {
  it('names the image with its window, its first and last points and its highest', () => {
    render(
      <HealthTrend
        label="Memory"
        points={[398 * MB, 430 * MB, 412 * MB]}
        window="hour"
        format={formatBytes}
        collectingSince="16 Dec 2026, 10:00 UTC"
      />,
    );
    expect(screen.getByRole('img', { name: 'Memory, last hour: from 398 MB to 412 MB, highest 430 MB.' })).toBeInTheDocument();
    expect(screen.getByText('max 430 MB')).toBeInTheDocument();
  });

  it('reads Collecting since with fewer than three points', () => {
    render(
      <HealthTrend label="Memory" points={[1, null, 2]} window="day" format={String} collectingSince="16 Dec 2026, 10:00 UTC" />,
    );
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Collecting since 16 Dec 2026, 10:00 UTC')).toBeInTheDocument();
  });

  it('breaks the line at a gap', () => {
    expect(lineSegments([1, 2, null, 3, 4], 4, 1)).toHaveLength(2);
    const { container } = render(
      <HealthTrend label="Loop" points={[1, 2, null, 3, 4]} window="hour" format={String} collectingSince="x" />,
    );
    expect(container.querySelectorAll('polyline')).toHaveLength(2);
  });

  it('stacks failures in the bar form and names them', () => {
    const { container } = render(
      <HealthTrend
        label="Model calls"
        points={[2, 4, 0, 6]}
        failures={[0, 1, 0, 3]}
        variant="bars"
        failuresLabel="Failed"
        maxSuffix="/ 10 s"
        window="day"
        format={String}
        collectingSince="x"
      />,
    );
    expect(screen.getByRole('img', { name: 'Model calls, last 24 hours: from 2 to 6, highest 6; failed up to 3.' })).toBeInTheDocument();
    expect(container.querySelectorAll('rect.fill-critical')).toHaveLength(2);
    expect(screen.getByText('max 6 / 10 s')).toBeInTheDocument();
  });
});
