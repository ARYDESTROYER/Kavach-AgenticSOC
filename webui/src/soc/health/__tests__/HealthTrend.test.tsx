/**
 * HealthTrend (HEALTH SPEC 6.6): a named image with a visible "highest, window" label in the
 * value's unit that never reads below the current figure; gaps break the line; bars stack
 * failures, with the failure legend only when the window holds one; a window of zero bars
 * says so instead of drawing an empty chart; fewer than three points read "Collecting since".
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
    expect(screen.getByText('highest 430 MB, last hour')).toBeInTheDocument();
  });

  it('counts the current reading towards the highest, so the label never reads below it', () => {
    render(
      <HealthTrend
        label="Memory"
        points={[340 * MB, 350 * MB, 349 * MB]}
        current={351 * MB}
        window="hour"
        format={formatBytes}
        collectingSince="x"
      />,
    );
    expect(screen.getByText('highest 351 MB, last hour')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Memory, last hour: from 340 MB to 349 MB, highest 351 MB.' })).toBeInTheDocument();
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
        maxSuffix="per 10 s"
        window="day"
        format={String}
        collectingSince="x"
      />,
    );
    expect(screen.getByRole('img', { name: 'Model calls, last 24 hours: from 2 to 6, highest 6; failed up to 3.' })).toBeInTheDocument();
    expect(container.querySelectorAll('rect.fill-critical')).toHaveLength(2);
    expect(screen.getByText('highest 6 per 10 s, last 24 hours')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
  });

  it('draws no failure legend when the window holds no failure', () => {
    render(
      <HealthTrend
        label="API requests"
        points={[3, 4, 5]}
        failures={[0, 0, 0]}
        variant="bars"
        failuresLabel="Server errors"
        maxSuffix="per 10 s"
        window="hour"
        format={String}
        collectingSince="x"
      />,
    );
    expect(screen.getByRole('img')).toBeInTheDocument();
    expect(screen.queryByText('Server errors')).toBeNull();
  });

  it('says None for a window of zero bars instead of an empty chart', () => {
    const { container } = render(
      <HealthTrend
        label="Model calls"
        points={[0, 0, 0, 0]}
        failures={[0, 0, 0, 0]}
        variant="bars"
        failuresLabel="Failed"
        maxSuffix="per 10 s"
        window="hour"
        format={String}
        collectingSince="x"
      />,
    );
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText('Failed')).toBeNull();
    expect(container.textContent).toBe('None, last hour');
  });
});
