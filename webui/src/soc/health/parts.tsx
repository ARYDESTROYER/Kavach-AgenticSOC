/**
 * Health (Round 20, HEALTH SPEC 6.5, 6.9): the small parts every group shares.
 *
 * - `HealthGroup`: a `SettingsGroup` with the section's anchor id, its scope caption and its
 *   state word in the title row's action slot. The group container takes focus
 *   (`tabIndex={-1}` through the primitive's spread props) so a strip tile, a "View" link or
 *   a deep link can move focus there and a screen reader announces the group's name. Its
 *   status rows read across the panel: the content cap of a full-width section's control
 *   row is lifted here, so a value sits on the panel's end as in the mockup.
 * - `CheckLink`: a check's link. An anchor scrolls to its group in place and moves focus
 *   there; a page link goes through the router (so a page's leave guard is asked first).
 * - `NotMeasured`: "Not measured" with a help tip holding the reason.
 * - `focusGroup`: scroll a group into view (instantly under reduced motion) and focus it.
 */
import * as React from 'react';

import { cn } from '@/lib/cn';
import { PANEL_LINK_CLASS } from '@/design-system/panel-link';
import { StatusDot, type StatusTone } from '@/design-system/status-dot';
import { ExplainTrigger } from '@/design-system/explain';
import { ArrowRight } from 'lucide-react';
import type { Explanation } from '@/lib/explain/types';
import type { HealthSectionId, HealthSectionStateWord, RuntimeHealth } from '@/lib/types-health';
import { HelpTip } from '@/soc/components/HelpTip';
import { safeRouteHref, useRouteLinkClick } from '@/soc/route-link';
import { SettingsGroup } from '@/soc/pages/settings/primitives';

import { HEALTH_COPY, SECTION_CAPTIONS, SECTION_TITLES, STATE_WORDS } from './copy';
import { explainSection } from './explain';
import { groupId, type LinkTarget } from './health-view';

/** The tone of a section's state word (HEALTH SPEC 6.5: OK neutral, problems coloured). */
export const STATE_TONES: Record<HealthSectionStateWord, StatusTone> = {
  ok: 'neutral',
  attention: 'warning',
  failed: 'critical',
  not_measured: 'neutral',
  hidden: 'neutral',
};

/** Scroll a group into view and move focus to it (HEALTH SPEC 6.9). */
export function focusGroup(section: HealthSectionId, reducedMotion = false): boolean {
  const el = typeof document === 'undefined' ? null : document.getElementById(groupId(section));
  if (!el) return false;
  try {
    el.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
  } catch {
    /* jsdom and old engines */
  }
  el.focus({ preventScroll: true });
  return true;
}

/** Reduced motion, read once per call (no subscription: a scroll is a single event). */
export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export interface HealthGroupProps {
  section: HealthSectionId;
  state: HealthSectionStateWord;
  /** The reading: the state word explains itself from it (what would change it). */
  health?: RuntimeHealth;
  children: React.ReactNode;
  className?: string;
}

export function HealthGroup({ section, state, health, children, className }: HealthGroupProps) {
  const word = (
    <StatusDot tone={STATE_TONES[state]} data-testid={`health-group-state-${section}`}>
      {STATE_WORDS[state]}
    </StatusDot>
  );
  return (
    <SettingsGroup
      id={groupId(section)}
      title={SECTION_TITLES[section]}
      caption={SECTION_CAPTIONS[section]}
      tabIndex={-1}
      data-health-group={section}
      data-health-state={state}
      className={cn(
        'rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        // A status read-out, not a form: the value sits on the panel's end.
        '[&_[data-setting-row-content]]:max-w-none',
        className,
      )}
      action={health ? <ExplainTrigger explanation={explainSection(health, section, state)}>{word}</ExplainTrigger> : word}
    >
      {children}
    </SettingsGroup>
  );
}

export interface CheckLinkProps {
  target: LinkTarget;
  className?: string;
}

/** A check's or a row's link in the panel link grammar. */
export function CheckLink({ target, className }: CheckLinkProps) {
  const href = safeRouteHref(target.href);
  const routeClick = useRouteLinkClick(target.kind === 'page' ? href : undefined);
  if (!href) return null;
  const onClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (target.kind === 'anchor') {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (focusGroup(target.section, prefersReducedMotion())) event.preventDefault();
      return;
    }
    routeClick(event);
  };
  return (
    <a href={href} onClick={onClick} className={cn(PANEL_LINK_CLASS, className)} data-panel-link="">
      {target.label}
      {target.kind === 'anchor' ? <span className="sr-only"> {target.groupTitle}</span> : null}
      <ArrowRight className="size-3.5 shrink-0" aria-hidden />
    </a>
  );
}

/** A plain in-app link in the panel link grammar ("Open Sources", "Jobs"). */
export function PageLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  const safe = safeRouteHref(href);
  const onClick = useRouteLinkClick(safe);
  if (!safe) return null;
  return (
    <a href={safe} onClick={onClick} className={cn(PANEL_LINK_CLASS, className)} data-panel-link="">
      {children}
      <ArrowRight className="size-3.5 shrink-0" aria-hidden />
    </a>
  );
}

/** "Not measured", muted, with its reason in a help tip. */
export function NotMeasured({ reason, label }: { reason?: string | null; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
      {HEALTH_COPY.notMeasured}
      {reason ? <HelpTip text={reason} label={`Why ${label} is not measured`} alwaysPopover /> : null}
    </span>
  );
}

/** A row value: tabular figures in ink, an optional second muted line, an optional trend. */
export function RowValue({
  children,
  second,
  trend,
  tone,
  explanation,
  className,
}: {
  children: React.ReactNode;
  second?: React.ReactNode;
  trend?: React.ReactNode;
  tone?: StatusTone;
  /** A computed figure explains its window, threshold and rounding (hover or select it). */
  explanation?: Explanation | null;
  className?: string;
}) {
  const value = explanation ? <ExplainTrigger explanation={explanation}>{children}</ExplainTrigger> : children;
  const main =
    tone && tone !== 'neutral' ? (
      <StatusDot tone={tone} wrap>
        {value}
      </StatusDot>
    ) : (
      <span className="text-sm text-foreground">{value}</span>
    );
  return (
    <span className={cn('flex min-w-0 flex-col items-start gap-1 sm:items-end', className)}>
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 tabular-nums sm:justify-end">
        <span className="min-w-0 sm:text-right">{main}</span>
        {trend}
      </span>
      {second ? <span className="text-xs text-muted-foreground sm:text-right">{second}</span> : null}
    </span>
  );
}

/**
 * One row of a phone list (HEALTH SPEC 6.10): the name and its state word on the first line,
 * the facts on the lines under it. Wraps rather than truncating, so nothing needs a hover.
 */
export function PhoneRow({
  title,
  status,
  children,
}: {
  title: React.ReactNode;
  status: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="min-w-0 px-4 py-3" data-list-row="">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <span className="min-w-0 break-words text-base font-medium text-foreground">{title}</span>
        <span className="shrink-0">{status}</span>
      </div>
      {children ? <div className="mt-0.5 space-y-0.5 text-sm text-muted-foreground">{children}</div> : null}
    </li>
  );
}
