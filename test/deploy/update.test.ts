/**
 * @file The update script for the VM, including rollback, run with stand-ins for system commands.
 */

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Spawning Git Bash and 30 health-check stub calls is slow on Windows under parallel load.
vi.setConfig({ testTimeout: 30_000 })

const GIT_BASH = 'C:\\Program Files\\Git\\bin\\bash.exe'
const bash = process.platform === 'win32' ? GIT_BASH : 'bash'
const hasBash = spawnSync(bash, ['-c', 'true']).status === 0
const updateSource = readFileSync(join(import.meta.dirname, '../../deploy/update.sh'), 'utf8')

let dir: string, app: string, newDir: string, oldDir: string, calls: string, scriptPath: string

/** Puts a stand-in for a command where the script finds it first. */
const stub = (name: string, body: string) => writeFileSync(join(dir, 'bin', name), `#!/bin/bash\n${body}\n`, { mode: 0o755 })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'spades-update-test-')).replaceAll('\\', '/')
  app = `${dir}/opt/spades`
  newDir = `${dir}/opt/spades.new`
  oldDir = `${dir}/opt/spades.old`
  calls = `${dir}/calls.txt`
  scriptPath = `${dir}/update.sh`
  mkdirSync(`${dir}/bin`, { recursive: true })
  mkdirSync(`${app}/deploy`, { recursive: true })
  writeFileSync(`${app}/version.txt`, 'old')
  writeFileSync(calls, '')

  // Redirect the hardcoded /opt/spades paths into the temporary test directory.
  const patched = updateSource
    .replace('APP=/opt/spades', `APP="${app}"`)
    .replace('NEW=/opt/spades.new', `NEW="${newDir}"`)
    .replace('OLD=/opt/spades.old', `OLD="${oldDir}"`)
  writeFileSync(scriptPath, patched, { mode: 0o755 })

  stub('git', `echo "git $*" >> "$CALLS"
if [[ $1 == clone ]]; then
  mkdir -p "$4/deploy"
  echo new > "$4/version.txt"
  cat > "$4/deploy/build.sh" <<'EOF'
#!/bin/bash
echo "build $1" >> "$CALLS"
if [ "\${FAIL_BUILD:-0}" = "1" ]; then exit 1; fi
EOF
  chmod +x "$4/deploy/build.sh"
elif [[ "$*" == *"branch --show-current"* ]]; then
  echo main
elif [[ "$*" == *"remote get-url"* ]]; then
  echo origin-url
elif [[ "$*" == *"rev-parse --abbrev-ref"* ]]; then
  echo origin/main
elif [[ "$*" == *"rev-parse @"* ]]; then
  echo abc1234
elif [[ "$*" == *"log -1"* ]]; then
  echo "abc1234 new commit"
fi`)
  stub('runuser', 'echo "runuser $*" >> "$CALLS"')
  stub('systemctl', 'echo "systemctl $*" >> "$CALLS"')
  stub('sleep', 'true')
  stub('curl', `echo "curl $*" >> "$CALLS"
if [ "\${FAIL_HEALTH:-0}" = "1" ]; then exit 1; fi`)
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Runs the patched update script with the stand-ins. */
const runUpdate = (env: Record<string, string> = {}) => spawnSync(
  bash,
  ['-c', 'PATH="$(cd "$BIN" && pwd):$PATH" exec bash "$0"', scriptPath],
  {
    encoding: 'utf8',
    env: { ...process.env, BIN: `${dir}/bin`, CALLS: calls, PATH: `${process.env.PATH}${delimiter}`, ...env },
  },
)

test.skipIf(!hasBash)('builds separately, backs up as deploy, swaps, restarts and checks health', () => {
  const result = runUpdate()
  expect(result.status).toBe(0)
  expect(result.stderr).toBe('')
  expect(result.stdout).toContain('Updated to abc1234 new commit')
  expect(readFileSync(`${app}/version.txt`, 'utf8').trim()).toBe('new')
  expect(readFileSync(`${oldDir}/version.txt`, 'utf8').trim()).toBe('old')
  const log = readFileSync(calls, 'utf8')
  expect(log).toContain('--kind deploy')
  expect(log.indexOf('--kind deploy')).toBeLessThan(log.indexOf('systemctl restart spades'))
})

test.skipIf(!hasBash)('rolls back to the old version when health check fails', () => {
  const result = runUpdate({ FAIL_HEALTH: '1' })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('Going back to the old one')
  expect(readFileSync(`${app}/version.txt`, 'utf8').trim()).toBe('old')
  expect(readFileSync(`${newDir}/version.txt`, 'utf8').trim()).toBe('new')
  const restarts = readFileSync(calls, 'utf8').split('\n').filter(l => l === 'systemctl restart spades')
  expect(restarts).toHaveLength(2)
})

test.skipIf(!hasBash)('a failed build leaves the live version untouched and does not restart', () => {
  const result = runUpdate({ FAIL_BUILD: '1' })
  expect(result.status).not.toBe(0)
  expect(readFileSync(`${app}/version.txt`, 'utf8').trim()).toBe('old')
  const log = readFileSync(calls, 'utf8')
  expect(log).not.toContain('systemctl restart spades')
  expect(log).not.toContain('--kind deploy')
})
