/**
 * Round 19 SRC (sources SPEC 5.4 step 2, 5.5): the Connection section. The manifest's
 * connection or receiver fields (mapping keys and the pattern live in their own sections,
 * so a value never has two places, S12). For an Elasticsearch-family connector, "Where is
 * the data?": "Its own address" or "This deployment's Elasticsearch connection" (a blank
 * URL that uses the deployment's read side; it hides the URL and the key). "How to create
 * a read-only key" names the key `agentic-soc-read`. An HTTP receiver shows its address
 * with Copy once the source is saved.
 */
import * as React from 'react';
import { BookOpen, Copy } from 'lucide-react';
import { toast } from 'sonner';

import { copyText } from '@/lib/clipboard';
import type { ConnectorManifest } from '@/lib/types';
import { Button } from '@/ui/button';
import { Label } from '@/ui/label';
import { RadioGroup, RadioGroupItem } from '@/ui/radio-group';

import { connectionFields, manifestIsElasticFamily, type SourceDraft } from '../draft';
import { FieldRow } from './fields';
import { SectionShell } from './SectionShell';

const DEPLOYMENT_ONLY_KEYS = new Set(['es_url', 'es_api_key', 'es_ca_cert', 'es_verify_certs']);

export const READ_ONLY_KEY_HELP = [
  'Create an API key with read access to the log indices only, never the elastic superuser or kibana_system. In Kibana Dev Tools:',
  'POST /_security/api_key',
  '{ "name": "agentic-soc-read", "role_descriptors": { "agentic_soc_read": { "cluster": [], "indices": [ { "names": ["logs-*"], "privileges": ["read", "view_index_metadata"] } ] } } }',
  'Paste the encoded key from the answer into the key field. Change "logs-*" to the patterns this source reads.',
].join('\n');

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
  return (
    <SectionShell id="connection" title="Connection">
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
          <div key={f.key} className={f.type === 'textarea' ? 'md:col-span-2' : undefined} data-field-key={f.key}>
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
            />
          </div>
        ))}
      </div>
      {elastic && !draft.useDeployment ? (
        <details className="rounded-md border border-border bg-muted/30 px-3 py-2">
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
            <BookOpen className="size-4 text-muted-foreground" aria-hidden />
            How to create a read-only key
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-muted-foreground">
            {READ_ONLY_KEY_HELP}
          </pre>
        </details>
      ) : null}
      {http ? (
        savedId ? (
          <div className="space-y-1">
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
    </SectionShell>
  );
}

export default ConnectionSection;
