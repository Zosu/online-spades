/**
 * @file The build script for the VM, run with stand-ins for the commands that need a real server.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

// Runs deploy/build.sh with stand-ins for the system commands, which record how they were called.
// It needs bash and git. It can't show that the real commands behave the same on the VM.

const GIT_BASH = 'C:\\Program Files\\Git\\bin\\bash.exe'
const bash = process.platform === 'win32' ? GIT_BASH : 'bash'
const hasBash = spawnSync(bash, ['-c', 'true']).status === 0
const script = join(import.meta.dirname, '../../deploy/build.sh').replaceAll('\\', '/')

let dir: string, app: string, calls: string
/** Puts a stand-in for a command where the script finds it first. */
const stub = (name: string, body: string) => writeFileSync(join(dir, 'bin', name), `#!/bin/bash\n${body}\n`, { mode: 0o755 })
/** Runs git in the example project. */
const git = (...args: string[]) => spawnSync('git', ['-C', app, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args])

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'spades-build-test-')).replaceAll('\\', '/')
  app = `${dir}/app`
  calls = `${dir}/calls.txt`
  mkdirSync(`${dir}/bin`)
  mkdirSync(`${app}/dist`, { recursive: true })
  writeFileSync(`${app}/package.json`, '{}')
  writeFileSync(`${app}/dist/old.js`, 'old')
  git('init', '-q')
  git('add', 'package.json')
  git('commit', '-qm', 'x')
  writeFileSync(calls, '')
  for (const name of ['id', 'useradd', 'chown', 'pkill']) stub(name, `echo "${name} $*" >> "$CALLS"`)
  stub('setsid', 'shift; "$@"')
  // Runs the rest as given, marked as being the build user.
  stub('runuser', 'echo "runuser $2" >> "$CALLS"; shift 3; AS=builder "$@"')
  stub('env', 'while [[ $1 == -i || $1 == *=* ]]; do shift; done; "$@"')
  stub('npm', `echo "npm \${AS:-root} $*" >> "$CALLS"
if [[ $1 == run ]]; then mkdir dist; echo new > dist/new.js; eval "$SABOTAGE"; fi`)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Runs the build script with the stand-ins. */
const build = (sabotage = '') => spawnSync(bash, ['-c', 'PATH="$(cd "$BIN" && pwd):$PATH" exec bash "$0" "$1"', script, app], {
  encoding: 'utf8', env: { ...process.env, BIN: `${dir}/bin`, CALLS: calls, SABOTAGE: sabotage, PATH: process.env.PATH + delimiter },
})

test.skipIf(!hasBash)('packages only run their own code as the build user', () => {
  const result = build()
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  const lines = readFileSync(calls, 'utf8').trim().split('\n')
  expect(lines).toContain('runuser spades-build')
  expect(lines.filter(l => l.startsWith('npm'))).toEqual([
    'npm builder ci --no-fund --no-audit',
    'npm builder run build',
    'npm root ci --omit=dev --ignore-scripts --no-fund --no-audit',
  ])
  expect([existsSync(`${app}/dist/new.js`), existsSync(`${app}/dist/old.js`)]).toEqual([true, false])
})

test.skipIf(!hasBash)('a failed build leaves the folder alone', () => {
  expect(build('exit 1').status).not.toBe(0)
  expect(existsSync(`${app}/dist/old.js`)).toBe(true)
})

test.skipIf(!hasBash)('a build containing anything but plain files is refused', () => {
  const result = build('mkfifo dist/pipe')
  expect(result.status).not.toBe(0)
  expect(result.stderr).toContain('unexpected')
  expect(existsSync(`${app}/dist/old.js`)).toBe(true)
})
