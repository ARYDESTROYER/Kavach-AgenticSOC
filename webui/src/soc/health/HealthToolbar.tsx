/**
 * Health › the toolbar row (HEALTH SPEC 6.2, 6.3, 6.7): the Checked line on its start, and
 * Hour or Day, Copy diagnostics and Refresh on its end. The Checked line's place is fixed at
 * every width: a failed refresh or a planned update changes its words, never the layout.
 * Below 640 px the row stacks: the Checked line, the trend control at full width, then Copy
 * diagnostics and Refresh.
 */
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

function CheckedLine({ checkedAt, refreshFailed, plannedUpdate, onRefresh }: Pick<HealthToolbarProps, 'checkedAt' | 'refreshFailed' | 'plannedUpdate' | 'onRefresh'>) {
  if (plannedUpdate && (refreshFailed || !checkedAt)) {
    return <span>{HEALTH_COPY.plannedUpdate}</span>;
  }
  if (refreshFailed && checkedAt) {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusDot tone="warning" wrap>
          {HEALTH_COPY.refreshFailed} <TimeText value={checkedAt} kind="event" />
        </StatusDot>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex min-h-6 items-center rounded-sm text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {HEALTH_COPY.tryAgain}
        </button>
      </span>
    );
  }
  if (!checkedAt) return <span aria-hidden="true">&nbsp;</span>;
  return (
    <span>
      {HEALTH_COPY.checked} <TimeText value={checkedAt} kind="event" />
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
  return (
    <div
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
      data-testid="health-toolbar"
    >
      <p className="min-h-6 text-sm tabular-nums text-muted-foreground" data-testid="health-checked">
        <CheckedLine checkedAt={checkedAt} refreshFailed={refreshFailed} plannedUpdate={plannedUpdate} onRefresh={onRefresh} />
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
          <RefreshButton display="icon" refreshing={refreshing} onClick={onRefresh} label="Refresh health" />
        </div>
      </div>
    </div>
  );
}
