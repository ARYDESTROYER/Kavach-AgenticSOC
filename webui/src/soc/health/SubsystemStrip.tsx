/**
 * Health › the subsystem strip (HEALTH SPEC 6.4, HEALTH-D28): one `KpiStrip` of eight tiles,
 * one per section in page order, so its cell count never changes. Each tile holds the
 * section's state word and one context line with its most telling figure. A tile is a
 * button that scrolls to its group and moves focus there; a Hidden tile is not a button.
 * Only a Failed tile carries tone (the word in red); words never count up (`roll={false}`).
 * Hovering a word shows what it means and what would change it (the tile is a button, so
 * the hover line is the mouse-only kind; the group's own state word is the keyboard's
 * Explain, one press away).
 */
import { ExplainTrigger } from '@/design-system/explain';
import type { BoundTimeFormat } from '@/soc/appearance';
import { KpiStrip } from '@/soc/components/KpiStrip';
import { KpiTile } from '@/soc/components/KpiTile';
import type { RuntimeHealth } from '@/lib/types-health';

import { HEALTH_COPY, SECTION_SHORT, STATE_WORDS } from './copy';
import { explainSection } from './explain';
import { SECTION_ORDER, sectionState, tileContext } from './health-view';
import { focusGroup, prefersReducedMotion } from './parts';

export interface SubsystemStripProps {
  health: RuntimeHealth;
  t: BoundTimeFormat;
}

export function SubsystemStrip({ health, t }: SubsystemStripProps) {
  return (
    <KpiStrip
      label={HEALTH_COPY.stripLabel}
      density="compact"
      data-testid="health-strip"
      // A status strip never hides a failing part on a phone (Round 21 UIG2-D11).
      phoneCollapse={false}
    >
      {SECTION_ORDER.map((section) => {
        const state = sectionState(health, section);
        const word = STATE_WORDS[state];
        return (
          <KpiTile
            key={section}
            testId={`health-${section}`}
            label={SECTION_SHORT[section]}
            // One word size for the whole strip: a state word is not a figure, so the
            // tile's numeral ladder (which shrinks long text) does not apply to it.
            value={
              <ExplainTrigger explanation={explainSection(health, section, state)} mode="row-hover">
                <span className={state === 'failed' ? 'text-2xl text-critical-text' : 'text-2xl'} data-health-state={state}>
                  {word}
                </span>
              </ExplainTrigger>
            }
            accent={state === 'failed' ? 'critical' : undefined}
            context={tileContext(health, section, (iso) => t.dayTime(iso))}
            roll={false}
            onClick={state === 'hidden' ? undefined : () => focusGroup(section, prefersReducedMotion())}
          />
        );
      })}
    </KpiStrip>
  );
}
