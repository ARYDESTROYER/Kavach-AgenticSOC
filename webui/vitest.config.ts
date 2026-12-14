/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { resolveBuildReleaseIdentity } from './release.config';
import { resolveWhatsNewLatest } from './whats-new.config';

const RELEASE_IDENTITY = resolveBuildReleaseIdentity();

/**
 * Vitest config for the webui (dev-only). Kept SEPARATE from `vite.config.ts`
 * (the production build config) so the build path is untouched. Runs component
 * tests in jsdom with the React plugin and the jest-dom setup.
 */
export default defineConfig({
  plugins: [react()],
  define: {
    __TLSOC_RELEASE_IDENTITY__: JSON.stringify(RELEASE_IDENTITY),
    __AGENTIC_SOC_WHATS_NEW_LATEST__: JSON.stringify(resolveWhatsNewLatest()),
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    // A `*.tz.test.ts` file pins its own zone (Round 19 UIF): it sets `process.env.TZ` at run
    // time, which Node honours only in a process's main thread, never in a worker thread. So
    // those files run in a child process (`forks`); every other file keeps the default pool
    // and the host's zone. Anchored at this directory: a bare `**` never crosses a dot
    // directory (a checkout under `.claude/worktrees`).
    poolMatchGlobs: [[`${path.resolve(__dirname, 'src')}/**/*.tz.test.{ts,tsx}`, 'forks']],
  },
});
