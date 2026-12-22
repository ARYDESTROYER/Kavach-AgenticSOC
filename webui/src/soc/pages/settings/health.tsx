/**
 * Settings › Organization › Health (Round 20, HEALTH SPEC 6.1): the section's lazy wrapper.
 *
 * The Settings chunk carries only this file; the page itself (`soc/health/**`) loads when
 * the section opens. While it loads, the section shows its title row, a toolbar-high row
 * and the first-load box, so nothing moves when the page and its figures arrive. Health
 * needs no preferences: the Settings shell renders this wrapper even when they failed to
 * load (HEALTH-D16), because a store that refuses reads is exactly when Health explains why.
 */
import * as React from 'react';

import { RegionLoadingState } from '@/soc/components/RegionLoadingState';
import { EmptyState } from '@/soc/components/EmptyState';

import { SettingsSection } from './primitives';

function HealthUnavailable() {
  return (
    <EmptyState
      state="error"
      title="Could not open Health"
      description="This part of the Console did not load. Reload the page to try again."
    />
  );
}

const HealthBody = React.lazy(() =>
  import('@/soc/health/HealthSection').catch(() => ({ default: HealthUnavailable })),
);

function HealthFallback() {
  return (
    <div className="space-y-3">
      <div className="h-8" aria-hidden="true" />
      <div className="min-h-[36rem]">
        <RegionLoadingState
          page="settings"
          label="Checking health"
          description="Reading this server's figures."
          layout="panel"
          shape="panel"
        />
      </div>
    </div>
  );
}

export function HealthSettingsSection() {
  return (
    <SettingsSection width="full">
      <React.Suspense fallback={<HealthFallback />}>
        <HealthBody />
      </React.Suspense>
    </SettingsSection>
  );
}

export default HealthSettingsSection;
