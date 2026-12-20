/**
 * @file Command: checks whether this computer is configured for working on and releasing the project.
 *
 * Read-only. Run it with --help for usage, or see docs/scripts.md.
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, firefox, webkit } from '@playwright/test'
import { git, readOptions, ROOT, runMain } from './lib/cli.ts'
import { checkEnvironment, findBash } from './lib/doctor.ts'
import { DEFAULT_HOST } from './lib/vm.ts'

const HELP = `
Checks that this computer is set up for working on, testing and releasing Spades Online.

  npm run doctor
  node scripts/doctor.ts

Read-only. Prints what passed, what is missing, and how to fix each item.
Exit code: 0 if required checks passed, 1 if a required check failed, 2 if used wrongly.
`

/** Safely reads one Git config value, returning empty string if unset. */
function gitConfig(key: string): string {
  try { return git(ROOT, 'config', '--get', key).trim() } catch { return '' }
}

/** Returns the Playwright engines whose expected executables are missing. */
function missingPlaywrightBrowsers(): string[] {
  const missing: string[] = []
  if (!existsSync(chromium.executablePath())) missing.push('chromium')
  if (!existsSync(webkit.executablePath())) missing.push('webkit')
  const ffPath = firefox.executablePath()
  const localCopy = join(ROOT, '.superpowers', 'browsers')
  if (!existsSync(ffPath) && !existsSync(localCopy)) missing.push('firefox')
  return missing
}

/** Checks the local environment and prints a summary. */
function main(): number {
  readOptions(HELP, {})
  const hasBash = spawnSync(findBash(), ['-c', 'true']).status === 0
  const missing = missingPlaywrightBrowsers()
  const { ok, checks } = checkEnvironment({
    nodeVersion: process.version,
    hooksPath: gitConfig('core.hooksPath'),
    userEmail: gitConfig('user.email'),
    hasPrivateTerms: existsSync(join(ROOT, '.private-terms')),
    sshHost: DEFAULT_HOST,
    hasPlaywrightBrowsers: missing.length === 0,
    hasBash,
  })
  for (const c of checks) {
    const tag = c.status === 'ok' ? 'ok  ' : c.status === 'warn' ? 'WARN' : 'FAIL'
    const detail = c.name === 'Playwright browsers' && missing.length > 0 ? `missing: ${missing.join(', ')}` : c.detail
    console.log(`${tag} ${c.name.padEnd(20)} ${detail}`)
    if (c.fix) console.log(`     Fix: ${c.fix}`)
  }
  return ok ? 0 : 1
}

if (import.meta.main) await runMain(main)
