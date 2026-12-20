/**
 * @file Environment setup checker (`scripts/lib/doctor.ts`).
 */

import { expect, test } from 'vitest'
import type { EnvironmentInfo } from '../../scripts/lib/doctor.ts'
import { checkEnvironment, nodeMajor } from '../../scripts/lib/doctor.ts'

const GOOD: EnvironmentInfo = {
  nodeVersion: 'v24.2.0',
  hooksPath: '.githooks',
  userEmail: '12345+user@users.noreply.github.com',
  hasPrivateTerms: true,
  sshHost: 'spades-vm',
  hasPlaywrightBrowsers: true,
  hasBash: true,
}

test('parses Node major version', () => {
  expect([nodeMajor('v24.1.0'), nodeMajor('22.9.0'), nodeMajor('bad')]).toEqual([24, 22, 0])
})

test('all checks pass on a fully configured machine', () => {
  const { ok, checks } = checkEnvironment(GOOD)
  expect(ok).toBe(true)
  expect(checks.every(c => c.status === 'ok')).toBe(true)
})

test('old Node or missing hooks fail with fixes', () => {
  const { ok, checks } = checkEnvironment({ ...GOOD, nodeVersion: 'v22.0.0', hooksPath: '' })
  expect(ok).toBe(false)
  expect(checks.filter(c => c.status === 'fail').map(c => c.name)).toEqual(['Node.js', 'Git hooks'])
  expect(checks.filter(c => c.status === 'fail').every(c => Boolean(c.fix))).toBe(true)
})

test('optional settings warn without failing', () => {
  const { ok, checks } = checkEnvironment({
    ...GOOD,
    userEmail: '',
    hasPrivateTerms: false,
    sshHost: '',
    hasPlaywrightBrowsers: false,
    hasBash: false,
  })
  expect(ok).toBe(true)
  expect(checks.filter(c => c.status === 'warn')).toHaveLength(5)
})
