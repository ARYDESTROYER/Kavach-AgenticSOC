/**
 * Health › the toolbar row (HEALTH SPEC 6.2, 6.3, 6.7): the Checked line on its start, and
 * Hour or Day, Copy diagnostics and Refresh on its end. The Checked line's place is fixed at
 * every width: a failed refresh or a planned update changes its words, never the layout (it
 * keeps two lines below 640 px, where those wrap).
 * Below 640 px the row stacks: the Checked line, the trend control at full width, then Copy
 * diagnostics and Refresh.
 */
import * as React from 'react';

import { StatusDot } from '@/design-system/status-dot';
import { RefreshButton } from '@/soc/components/RefreshButton';
import { SegmentedControl } from '@/soc/components/SegmentedControl';
import { TimeText } from '@/soc/components/TimeText';

import { HEALTH_COPY } from './copy';
import { CopyDiagnostics } from './CopyDiagnostics';
import type { TrendWindowName } from './HealthTrend';

export interface HealthToolbarProps {
  /** The reading's time (`summary.generated_at`), or `null` before the first read. */
  checkedAt: string | null;
  refreshFailed: boolean;
  plannedUpdate: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  window: TrendWindowName;
  onWindowChange: (window: TrendWindowName) => void;
  /** No figures yet: Copy diagnostics waits for the first reading. */
  loading: boolean;
}

function CheckedLine({
  checkedAt,
  refreshFailed,
  plannedUpdate,
  onRefresh,
  onRetry,
}: Pick<HealthToolbarProps, 'checkedAt' | 'refreshFailed' | 'plannedUpdate' | 'onRefresh'> & { onRetry: () => void }) {
  if (plannedUpdate && (refreshFailed || !checkedAt)) {
    return <span>{HEALTH_COPY.plannedUpdate}</span>;
  }
  if (refreshFailed && checkedAt) {
    // One text flow, so "Try again" follows the time on the same line where it fits: on a
    // phone the whole line takes the two lines the Checked line keeps for it.
    return (
      <StatusDot tone="warning" wrap>
        {HEALTH_COPY.refreshFailed} <TimeText value={checkedAt} kind="stamp" />{' '}
        <button
          type="button"
          onClick={() => {
            onRetry();
            onRefresh();
          }}
          className="ml-1 rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {HEALTH_COPY.tryAgain}
        </button>
      </StatusDot>
    );
  }
  if (!checkedAt) return <span aria-hidden="true">&nbsp;</span>;
  return (
    <span>
      {HEALTH_COPY.checked} <TimeText value={checkedAt} kind="stamp" />
    </span>
  );
}

export function HealthToolbar({
  checkedAt,
  refreshFailed,
  plannedUpdate,
  refreshing,
  onRefresh,
  window,
  onWindowChange,
  loading,
}: HealthToolbarProps) {
  const refreshRef = React.useRef<HTMLButtonElement | null>(null);
  // "Try again" leaves the page once its read succeeds; a keyboard user who pressed it
  // continues from Refresh instead of the top of the page.
  const retriedRef = React.useRef(false);
  React.useEffect(() => {
    if (refreshFailed || !retriedRef.current) return;
    retriedRef.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) refreshRef.current?.focus();
  }, [refreshFailed]);
  return (
    <div
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
      data-testid="health-toolbar"
    >
      {/* Two lines kept below 640 px, where a failed refresh or a planned update wraps. */}
      <p className="min-h-10 text-sm tabular-nums text-muted-foreground sm:min-h-6" data-testid="health-checked">
        <CheckedLine
          checkedAt={checkedAt}
          refreshFailed={refreshFailed}
          plannedUpdate={plannedUpdate}
          onRefresh={onRefresh}
          onRetry={() => {
            retriedRef.current = true;
          }}
        />
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-2">
        <SegmentedControl<TrendWindowName>
          aria-label={HEALTH_COPY.trendWindow}
          size="sm"
          value={window}
          onValueChange={onWindowChange}
          options={[
            { value: 'hour', label: HEALTH_COPY.hour },
            { value: 'day', label: HEALTH_COPY.day },
          ]}
          className="w-full sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none"
        />
        <div className="flex items-center gap-2">
          <CopyDiagnostics disabled={loading} className="min-w-0 flex-1 sm:flex-none" />
          <RefreshButton
            ref={refreshRef}
            display="icon"
            refreshing={refreshing}
            holdFocus
            onClick={onRefresh}
            label="Refresh health"
            data-health-refresh=""
          />
        </div>
      </div>
    </div>
  );
}
