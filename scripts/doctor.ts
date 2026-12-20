/**
 * @file Command: checks whether this computer is configured for working on and releasing the project.
 *
 * Read-only. Run it with --help for usage, or see docs/scripts.md.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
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

/** Whether Playwright browser binaries exist in the default cache or local copy. */
function hasPlaywrightBrowsers(): boolean {
  const candidates = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'ms-playwright')
      : process.platform === 'darwin'
        ? join(homedir(), 'Library', 'Caches', 'ms-playwright')
        : join(homedir(), '.cache', 'ms-playwright'),
    join(ROOT, '.superpowers', 'browsers'),
  ].filter((p): p is string => Boolean(p))
  return candidates.some(dir => existsSync(dir) && readdirSync(dir).some(entry => /^(?:chromium|firefox|webkit)-/.test(entry)))
}

/** Checks the local environment and prints a summary. */
function main(): number {
  readOptions(HELP, {})
  const hasBash = spawnSync(findBash(), ['-c', 'true']).status === 0
  const { ok, checks } = checkEnvironment({
    nodeVersion: process.version,
    hooksPath: gitConfig('core.hooksPath'),
    userEmail: gitConfig('user.email'),
    hasPrivateTerms: existsSync(join(ROOT, '.private-terms')),
    sshHost: DEFAULT_HOST,
    hasPlaywrightBrowsers: hasPlaywrightBrowsers(),
    hasBash,
  })
  for (const c of checks) {
    const tag = c.status === 'ok' ? 'ok  ' : c.status === 'warn' ? 'WARN' : 'FAIL'
    console.log(`${tag} ${c.name.padEnd(20)} ${c.detail}`)
    if (c.fix) console.log(`     Fix: ${c.fix}`)
  }
  return ok ? 0 : 1
}

if (import.meta.main) await runMain(main)
