/**
 * @file The browser tests in `test/e2e`.
 *
 * They run the built site, so build it first: `npm run e2e` does both. More than three at a time makes
 * them unreliable. See docs/testing.md.
 */

import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 90_000,
  workers: 3,
  fullyParallel: true,
  reporter: 'line',
  use: { actionTimeout: 10_000, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
})
