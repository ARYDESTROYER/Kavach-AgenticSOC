/**
 * Health › the eight groups (HEALTH SPEC 6.5), in one column, paired in two from 75rem of
 * section width. Its own lazy chunk (SPEC 9.4: each Health chunk under 60 KB): the section
 * starts loading it as soon as it mounts, in parallel with the first read, and shows its
 * figures once both have arrived, so nothing appears in two steps.
 */
import { cn } from '@/lib/cn';

import { AiGroup } from './groups/AiGroup';
import { ApplicationGroup } from './groups/ApplicationGroup';
import { AuditGroup } from './groups/AuditGroup';
import { BackgroundGroup } from './groups/BackgroundGroup';
import { CachesGroup } from './groups/CachesGroup';
import { RealtimeGroup } from './groups/RealtimeGroup';
import { SourcesGroup } from './groups/SourcesGroup';
import { StoreGroup } from './groups/StoreGroup';
import type { GroupProps } from './groups/shared';

export default function HealthGroups(props: GroupProps) {
  const audit = props.health.audit;
  return (
    <div className="@container/health" data-testid="health-groups">
      <div className={cn('grid grid-cols-1 gap-10 @[75rem]/health:grid-cols-2 @[75rem]/health:gap-x-8')}>
        <ApplicationGroup {...props} />
        <StoreGroup {...props} />
        <SourcesGroup {...props} />
        <AiGroup {...props} />
        <BackgroundGroup {...props} />
        <RealtimeGroup {...props} />
        <CachesGroup {...props} />
        {audit ? <AuditGroup {...props} audit={audit} /> : null}
      </div>
    </div>
  );
}
