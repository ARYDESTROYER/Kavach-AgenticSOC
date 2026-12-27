/**
 * Round 21 (KGD, SIGNOFF W1): the key guides add 0 B to the entry chunk. Their host code
 * (the trigger and the index lookup) shares the credential field's chunk, which every Settings
 * route and the setup wizard's AI step already load, so the entry chunk's preload list gains
 * no name and no route gains an entry. That holds only while these import paths hold; the
 * stamped build measures the bytes (`bundle-first-paint.test.ts` keeps the guides off first
 * paint).
 */
import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..', '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const importsOf = (rel: string) =>
  [...read(rel).matchAll(/(?:import|export)\s[^'";]*?from\s+'([^']+)'|import\(\s*'([^']+)'\s*\)/g)].map((m) => m[1] ?? m[2]);

function productFiles(dir: string, out: string[] = []): string[] {
  for (const name of fs.readdirSync(path.join(SRC, dir))) {
    const rel = `${dir}/${name}`;
    if (fs.statSync(path.join(SRC, rel)).isDirectory()) {
      if (name !== '__tests__' && name !== 'node_modules') productFiles(rel, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) {
      out.push(rel);
    }
  }
  return out;
}

describe('the key guide host code shares the credential field chunk', () => {
  const files = productFiles('soc').concat(productFiles('lib'), productFiles('design-system'), productFiles('ui'));

  it('only SecretField imports the core, and only the core imports the trigger and the lookup', () => {
    const importersOf = (target: RegExp) =>
      files.filter((file) => importsOf(file).some((spec) => target.test(spec))).sort();
    expect(importersOf(/key-guides\/core$/)).toEqual(['soc/components/SecretField.tsx']);
    expect(importersOf(/(^\.\/|key-guides\/)KeyGuideTrigger$/)).toEqual(['soc/key-guides/core.ts']);
    expect(importersOf(/(^\.\/|key-guides\/)lookup$/)).toEqual(['soc/key-guides/KeyGuideTrigger.tsx', 'soc/key-guides/core.ts']);
  });

  it('the trigger and the lookup import only modules first paint already holds, and the panel lazily', () => {
    const allowed = new Set([
      'react',
      'lucide-react',
      '@/lib/cn',
      '@/lib/release',
      '@/lib/types',
      '@/design-system/loading',
      '@/soc/hooks/usePrefersReducedMotion',
      '@/ui/button',
      './lookup',
      './types',
      './guide-index.gen.json',
      './KeyGuidePanel',
    ]);
    for (const file of ['soc/key-guides/KeyGuideTrigger.tsx', 'soc/key-guides/lookup.ts']) {
      expect(importsOf(file).filter((spec) => !allowed.has(spec)), file).toEqual([]);
    }
    expect(read('soc/key-guides/KeyGuideTrigger.tsx')).toMatch(/React\.lazy\(\(\) => import\('\.\/KeyGuidePanel'\)\)/);
  });

  it("no key guide module imports the What's new InlineText (it would leave its chunk)", () => {
    const guides = files.filter((file) => file.startsWith('soc/key-guides/'));
    for (const file of guides) expect(importsOf(file), file).not.toContain('@/soc/whats-new/InlineText');
  });
});
