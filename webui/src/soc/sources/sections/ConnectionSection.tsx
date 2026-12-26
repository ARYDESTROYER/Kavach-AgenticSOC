/**
 * Round 19 SRC (sources SPEC 5.4 step 2, 5.5): the Connection section. The manifest's
 * connection or receiver fields (mapping keys and the pattern live in their own sections,
 * so a value never has two places, S12). For an Elasticsearch-family connector, "Where is
 * the data?": "Its own address" or "This deployment's Elasticsearch connection" (a blank
 * URL that uses the deployment's read side; it hides the URL and the key). An HTTP
 * receiver shows its address with Copy once the source is saved.
 *
 * Round 21 (KGD): the key guides sit under the fields they are for (the Elasticsearch key
 * guide names the one read-only request, with this source's patterns written in, KGD-D15);
 * a field with a guide spans the grid (KGD-D16). A connector with no guide on any of its
 * fields shows its setup text under **How to connect** at the end (KGD-D7), and one this
 * backend cannot read yet says so at the top (KGD-D6).
 */
import * as React from 'react';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';

import { Callout } from '@/design-system/callout';
import { copyText } from '@/lib/clipboard';
import type { ConnectorManifest } from '@/lib/types';
import {
  cannotReadYet,
  connectorHasGuide,
  HowToConnect,
  NOT_READ_YET_TITLE,
  notReadYetText,
  splitPatterns,
  type GuidePatterns,
} from '@/soc/key-guides';
import { Button } from '@/ui/button';
import { Label } from '@/ui/label';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';

import { connectionFields, manifestIsElasticFamily, type SourceDraft } from '../draft';
import { FieldRow, fieldSpansGrid } from './fields';
import { SectionShell } from './SectionShell';

const DEPLOYMENT_ONLY_KEYS = new Set(['es_url', 'es_api_key', 'es_ca_cert', 'es_verify_certs']);

/**
 * The index patterns this draft reads, for the Elasticsearch key guide (KGD SPEC 5.9.4):
 * the feeds that are read (role not `ignore`); else, with no feeds, the source's pattern
 * (the manifest default on a new source); else none. The guide checks each one before it
 * writes it in.
 */
export function draftPatterns(draft: Pick<SourceDraft, 'feeds' | 'pattern'>): GuidePatterns | undefined {
  if (draft.feeds.length) {
    const read = draft.feeds.filter((feed) => feed.role !== 'ignore').map((feed) => feed.pattern.trim());
    const values = [...new Set(read.filter(Boolean))];
    return values.length ? { values, of: 'source' } : undefined;
  }
  const values = splitPatterns(draft.pattern).map((p) => p.trim()).filter(Boolean);
  return values.length ? { values, of: 'source' } : undefined;
}

export interface ConnectionSectionProps {
  manifest: ConnectorManifest;
  draft: SourceDraft;
  onChange: (next: SourceDraft) => void;
  configuredSecrets: string[];
  secretLost: string[];
  showValidation: boolean;
  /** Offer "This deployment's Elasticsearch connection" (the deployment has a read key). */
  deploymentAvailable?: boolean;
  /** The saved source id of an HTTP receiver (its address is shown). */
  savedId?: string | null;
  readOnly?: boolean;
  /** Problems with a field's value found outside it, by field key (shown under that field). */
  fieldErrors?: Partial<Record<string, string>>;
}

export function ingestAddress(sourceId: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/api/ingest/${encodeURIComponent(sourceId)}`;
}

export function ConnectionSection({
  manifest,
  draft,
  onChange,
  configuredSecrets,
  secretLost,
  showValidation,
  deploymentAvailable,
  savedId,
  readOnly,
  fieldErrors,
}: ConnectionSectionProps) {
  const elastic = manifestIsElasticFamily(manifest);
  const fields = connectionFields(manifest).filter((f) => !(draft.useDeployment && DEPLOYMENT_ONLY_KEYS.has(f.key)));
  const setConfig = (key: string, v: unknown) => onChange({ ...draft, config: { ...draft.config, [key]: v } });
  const setSecret = (key: string, v: string) => onChange({ ...draft, secrets: { ...draft.secrets, [key]: v } });
  const http = manifest.source_type === 'webhook' || manifest.source_type === 'hec';
  const ids = React.useId();
  const patterns = draftPatterns(draft);
  return (
    <SectionShell id="connection" title="Connection">
      {cannotReadYet(manifest) ? (
        <Callout intent="warning" title={NOT_READ_YET_TITLE} data-testid="not-read-yet">
          {notReadYetText(manifest)}
        </Callout>
      ) : null}
      {elastic && (deploymentAvailable || draft.useDeployment) ? (
        <div className="space-y-1.5">
          <p id={`${ids}-where`} className="text-sm font-medium text-foreground">
            Where is the data?
          </p>
          <RadioGroup
            aria-labelledby={`${ids}-where`}
            value={draft.useDeployment ? 'deployment' : 'own'}
            onValueChange={(v) => onChange({ ...draft, useDeployment: v === 'deployment' })}
            disabled={readOnly}
            className="gap-2"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem id={`${ids}-own`} value="own" />
              <Label htmlFor={`${ids}-own`} className="cursor-pointer font-normal">
                Its own address
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem id={`${ids}-dep`} value="deployment" />
              <Label htmlFor={`${ids}-dep`} className="cursor-pointer font-normal">
                This deployment&apos;s Elasticsearch connection
              </Label>
            </div>
          </RadioGroup>
          {draft.useDeployment ? (
            <p className="text-xs text-muted-foreground">
              The source reads through the connection this deployment was set up with, using its read key.
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        {fields.map((f) => (
          <div
            key={f.key}
            className={f.type === 'textarea' || fieldSpansGrid(manifest.source_type, f) ? 'md:col-span-2' : undefined}
            data-field-key={f.key}
          >
            <FieldRow
              field={f}
              idBase={`src-${manifest.source_type}${ids}`}
              config={draft.config}
              secrets={draft.secrets}
              configuredSecrets={configuredSecrets}
              secretLost={secretLost}
              showValidation={showValidation}
              setConfig={setConfig}
              setSecret={setSecret}
              disabled={readOnly}
              error={fieldErrors?.[f.key]}
              sourceType={manifest.source_type}
              patterns={patterns}
            />
          </div>
        ))}
      </div>
      {http ? (
        savedId ? (
          <div className="space-y-1" data-testid="ingest-address">
            <p className="text-sm font-medium text-foreground">Address</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all rounded bg-muted px-2 py-1 font-mono text-xs text-foreground">{ingestAddress(savedId)}</code>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  if (await copyText(ingestAddress(savedId))) toast.success('Address copied');
                }}
              >
                <Copy className="size-3.5" aria-hidden />
                Copy
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Senders POST events to this address.</p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">The address works once you save the source.</p>
        )
      ) : null}
      {connectorHasGuide(manifest) ? null : <HowToConnect manifest={manifest} />}
    </SectionShell>
  );
}

export default ConnectionSection;
