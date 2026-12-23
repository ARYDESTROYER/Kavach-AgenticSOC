/**
 * Round 21 (SRC-D13): a source's mark in the Sources list. A source started from a preset this
 * version knows (its `preset_id` names a preset of the source's own type in the loaded
 * manifests) shows the preset's category mark; any other source shows its connector's mark.
 * Display only, decorative: the row's text names the source.
 */
import type { ConnectorManifest, SourceInstance } from '@/lib/types';
import { CategoryMark } from '@/design-system/category-mark';
import { SourceMark } from '@/design-system/source-mark';

import { presetOfSource } from './preset-lookup';

export function SourceOrPresetMark({
  source,
  manifests,
  className,
}: {
  source: SourceInstance;
  manifests: readonly ConnectorManifest[];
  className?: string;
}) {
  const preset = presetOfSource(source, manifests);
  if (preset) return <CategoryMark category={preset.category} decorative className={className} data-source-type={source.source_type} />;
  return <SourceMark sourceType={source.source_type} decorative className={className} />;
}

export default SourceOrPresetMark;
