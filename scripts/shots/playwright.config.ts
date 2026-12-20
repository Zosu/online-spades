/**
 * @file Playwright settings for taking pictures. Kept apart so that the browser tests never run these files.
 */

import { defineConfig } from '@playwright/test'

/** Used only by scripts/shots.ts. The real browser tests have their own configuration. */
export default defineConfig({
  testDir: '.',
  testMatch: '*.shots.ts',
  outputDir: '../../.verify/shots',
  timeout: 240_000,
  workers: 3,
  fullyParallel: true,
  reporter: 'line',
  use: { actionTimeout: 10_000 },
})
