/**
 * The release badge's popover body (Round 19 UIX SPEC 5.1), a lazy chunk the badge loads
 * on its first open (warmed on hover and focus), so none of it rides the entry chunk.
 *
 * It names the compiled Console provenance and the runtime backend provenance (a
 * disagreement is conspicuous and can never render Stable), the upstream source notice
 * as a section (it was a top-bar chip until Round 19), and the "System updates" row when
 * updates are unavailable here, whose "Why" opens the update sheet. Every value is plain
 * text (#9).
 */
import { ExternalLink } from 'lucide-react';

import type { ReleasePresentation } from '@/lib/release';
import type { UpstreamReleaseNotice } from '@/lib/upstream-release';
import { Button } from '@/ui/button';
import { PopoverClose } from '@/ui/popover';
import { pageHash } from '../router';

/**
 * Why system updates are unavailable, named in the release badge's popover: the state
 * leaves the top bar, never its explanation.
 */
export interface ReleaseBadgeSystemUpdate {
  cause: 'unsupported' | 'unreadable';
  /** Opens the system update sheet with the blockers and their remediation. */
  onWhy: () => void;
}

export const SYSTEM_UPDATE_CAUSE_TEXT: Record<ReleaseBadgeSystemUpdate['cause'], string> = {
  unsupported: 'Unavailable on this deployment',
  unreadable: 'Update status could not be read',
};

/**
 * A source-only notice, as a section of the release badge's popover (Round 19 UIX SPEC
 * 5.1; it was a top-bar chip with its own popover). It deliberately offers no
 * activate/install action: a branch observation is not a deployed release and cannot
 * satisfy the same-origin preflight. Every value is plain text.
 */
export function UpstreamSourceNoticeSection({ notice }: { notice: UpstreamReleaseNotice }) {
  const { candidate, kind } = notice;
  const versionLabel = candidate.version ? `v${candidate.version}` : 'a new revision';

  return (
    <section
      className="space-y-3 border-t border-border pt-3"
      data-testid="upstream-source-notice-section"
      aria-label="Source available"
    >
      <div>
        <p className="font-semibold text-foreground">
          {kind === 'version' ? `${versionLabel} is available upstream` : 'Source revision differs'}
        </p>
        <p className="mt-1 leading-relaxed text-muted-foreground">
          {kind === 'version'
            ? `The ${candidate.channel === 'stable' ? 'Stable' : 'Testing'} branch publishes a newer version than this Console build.`
            : `The configured ${candidate.channel === 'stable' ? 'Stable' : 'Testing'} branch currently points to a different commit than this Console build.`}{' '}
          It has not been deployed here yet.
        </p>
      </div>
      <dl className="space-y-1.5 border-y border-border py-3">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Branch</dt>
          <dd className="break-all text-right font-mono text-foreground">{candidate.branch}</dd>
        </div>
        {candidate.version ? (
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Version</dt>
            <dd className="font-mono text-foreground">{candidate.version}</dd>
          </div>
        ) : null}
        {candidate.commit_sha ? (
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Commit</dt>
            <dd className="font-mono text-foreground">{candidate.commit_sha.slice(0, 12)}</dd>
          </div>
        ) : null}
      </dl>
      <p className="leading-relaxed text-muted-foreground">
        Review and deploy through your normal release pipeline. The Update button appears
        only after a matching Console and backend are already deployed and healthy.
      </p>
      {candidate.commit_url ? (
        <Button asChild variant="outline" size="sm" className="w-full">
          <a href={candidate.commit_url} target="_blank" rel="noreferrer">
            Review source commit
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        </Button>
      ) : null}
    </section>
  );
}

export interface ReleaseDetailsProps {
  release: ReleasePresentation;
  sourceNotice?: UpstreamReleaseNotice | null;
  systemUpdate?: ReleaseBadgeSystemUpdate | null;
}

export function ReleaseDetails({ release, sourceNotice = null, systemUpdate = null }: ReleaseDetailsProps) {
  const row = (label: string, value: string) => (
    <div className="flex min-w-0 items-start justify-between gap-4">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-all text-right font-mono text-foreground">{value}</dd>
    </div>
  );

  return (
    <>
      <div>
        <p className="font-semibold text-foreground">{release.contextLabel}</p>
        <p className="mt-0.5 text-muted-foreground">
          {release.channel === 'stable'
            ? 'Explicitly promoted from the protected main release path.'
            : 'Testing is the fail-safe default for source, integration, and preview builds.'}
        </p>
        {/* Round 16 (SPEC D7): the release tracker for this version; closes the popover. */}
        <PopoverClose asChild>
          <a href={pageHash('whats_new', { v: release.version })} className="text-primary underline">
            {`What's new in v${release.version}`}
          </a>
        </PopoverClose>
      </div>

      {sourceNotice ? <UpstreamSourceNoticeSection notice={sourceNotice} /> : null}

      {systemUpdate ? (
        <div
          className="flex items-center justify-between gap-3 border-t border-border pt-3"
          data-testid="release-badge-update-row"
        >
          <div className="min-w-0">
            <p className="font-semibold text-foreground">System updates</p>
            <p className="text-muted-foreground">{SYSTEM_UPDATE_CAUSE_TEXT[systemUpdate.cause]}</p>
          </div>
          <PopoverClose asChild>
            <Button type="button" variant="ghost" size="sm" onClick={systemUpdate.onWhy}>
              Why
            </Button>
          </PopoverClose>
        </div>
      ) : null}

      {release.mismatch ? (
        <p className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-2 text-warning-text">
          Console and backend build identities differ. This session is treated as Testing.
        </p>
      ) : null}

      {!release.provenanceComplete ? (
        <p className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-2 text-warning-text">
          Build provenance is incomplete. This installation stays Testing and cannot offer a
          verified update until both images are rebuilt with commit and build-time stamps.
        </p>
      ) : null}

      <div className="space-y-2 border-t border-border pt-3">
        <p className="font-semibold text-foreground">Console build</p>
        <dl className="space-y-1.5">
          {row('Version', release.console.version)}
          {row('Channel', release.console.channel === 'stable' ? 'Stable' : 'Testing')}
          {row('Commit', release.console.commitSha)}
          {row('Built', release.console.buildTime)}
        </dl>
      </div>

      {release.backend ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="font-semibold text-foreground">Backend build</p>
          <dl className="space-y-1.5">
            {row('Version', release.backend.version)}
            {row('Channel', release.backend.channel === 'stable' ? 'Stable' : 'Testing')}
            {row('Commit', release.backend.commitSha)}
            {row('Built', release.backend.buildTime)}
          </dl>
        </div>
      ) : (
        <p className="border-t border-border pt-3 text-muted-foreground">
          Backend build-info is unavailable; showing the immutable Console build stamp.
        </p>
      )}
    </>
  );
}

export default ReleaseDetails;
