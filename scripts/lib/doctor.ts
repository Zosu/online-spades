/**
 * @file Checks that this computer is set up cleanly for working on and releasing the project.
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

/** One environment check and how to fix it if it failed. */
export interface Check {
  name: string
  status: 'ok' | 'warn' | 'fail'
  detail: string
  fix?: string
}

/** What `checkEnvironment` inspects, passed in so tests never depend on the real machine. */
export interface EnvironmentInfo {
  nodeVersion: string
  hooksPath: string
  userEmail: string
  hasPrivateTerms: boolean
  sshHost: string
  hasPlaywrightBrowsers: boolean
  hasBash: boolean
}

/** Parses the major version from a Node version string like "v24.1.0" or "24.1.0". */
export function nodeMajor(version: string): number {
  const match = /^v?(\d+)/.exec(version.trim())
  return match ? Number(match[1]) : 0
}

/** Evaluates every setup requirement. Returns `ok: true` when no hard failure is present. */
export function checkEnvironment(info: EnvironmentInfo): { ok: boolean; checks: Check[] } {
  const checks: Check[] = []
  const major = nodeMajor(info.nodeVersion)
  checks.push(major >= 24
    ? { name: 'Node.js', status: 'ok', detail: info.nodeVersion }
    : { name: 'Node.js', status: 'fail', detail: `${info.nodeVersion} (needs >= 24)`, fix: 'Install Node 24 or later.' })

  checks.push(info.hooksPath === '.githooks'
    ? { name: 'Git hooks', status: 'ok', detail: '.githooks enabled' }
    : { name: 'Git hooks', status: 'fail', detail: info.hooksPath ? `set to "${info.hooksPath}"` : 'not enabled', fix: 'Run: npm run hooks' })

  const noreply = /@users\.noreply\.github\.com$/i.test(info.userEmail.trim())
  checks.push(noreply
    ? { name: 'Git email', status: 'ok', detail: 'noreply address configured' }
    : { name: 'Git email', status: 'warn', detail: info.userEmail ? 'not a GitHub noreply email' : 'not set', fix: 'Set git config user.email to your @users.noreply.github.com address.' })

  checks.push(info.hasPrivateTerms
    ? { name: '.private-terms', status: 'ok', detail: 'present' }
    : { name: '.private-terms', status: 'warn', detail: 'missing', fix: 'Create .private-terms with any private names or aliases, one per line.' })

  checks.push(info.hasPlaywrightBrowsers
    ? { name: 'Playwright browsers', status: 'ok', detail: 'installed' }
    : { name: 'Playwright browsers', status: 'warn', detail: 'not found', fix: 'Run: npx playwright install' })

  checks.push(info.hasBash
    ? { name: 'Bash', status: 'ok', detail: 'available (for shell syntax checks and deploy tests)' }
    : { name: 'Bash', status: 'warn', detail: 'not found', fix: 'Install Git for Windows (or bash) to run deploy shell tests locally.' })

  checks.push(info.sshHost.trim()
    ? { name: 'SPADES_SSH_HOST', status: 'ok', detail: 'set' }
    : { name: 'SPADES_SSH_HOST', status: 'warn', detail: 'not set (only needed for release, audit-game and pull-backup)', fix: 'Set SPADES_SSH_HOST or pass --host NAME to VM scripts.' })

  return { ok: checks.every(c => c.status !== 'fail'), checks }
}

/** Finds the bash binary on Windows (Git Bash) or POSIX. */
export function findBash(): string {
  if (process.platform !== 'win32') return 'bash'
  const gitBash = join('C:\\Program Files\\Git\\bin', 'bash.exe')
  return existsSync(gitBash) ? gitBash : 'bash'
}
