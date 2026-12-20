/**
 * @file CLI validation and threshold exit codes for `test/sim/run.ts`.
 */

import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'

// Spawns multiple Node processes on Windows.
vi.setConfig({ testTimeout: 30_000 })

const SIM = join(import.meta.dirname, '../sim/run.ts')
const run = (...args: string[]) => spawnSync(process.execPath, [SIM, ...args], { encoding: 'utf8' })

test('prints help and rejects invalid arguments with exit code 2', () => {
  expect(run('--help').stdout).toContain('--min-win-rate')
  expect(run('--games', 'abc').status).toBe(2)
  expect(run('--seed', '-1').status).toBe(2)
  expect(run('--a', 'impossible').status).toBe(2)
  expect(run('--mixed', '--min-win-rate', '50').status).toBe(2)
})

test('fails with exit code 1 when win rate is below --min-win-rate', () => {
  const res = run('--games', '2', '--a', 'easy', '--b', 'hard', '--seed', '1', '--min-win-rate', '100')
  expect(res.status).toBe(1)
  expect(res.stderr).toContain('below --min-win-rate')
})
