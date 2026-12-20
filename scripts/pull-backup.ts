/**
 * @file Command: downloads the latest database backup from the live VM safely in binary mode.
 *
 * Streams raw bytes straight from SSH to a temporary file (avoiding PowerShell/CMD text corruption),
 * verifies SQLite integrity locally, and moves it into place only if it checks out.
 * Run it with --help for usage, or see docs/scripts.md.
 */

import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, renameSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isSafeBackupName, verifyBackupFile } from './lib/backup.ts'
import { Problem, readOptions, ROOT, runMain, UsageError } from './lib/cli.ts'
import { DEFAULT_HOST, requireHost, runOnVm } from './lib/vm.ts'

const HELP = `
Downloads the newest backup from the live VM safely as raw bytes and checks its integrity.
Safe to run in PowerShell, Command Prompt, or any other terminal.

  node scripts/pull-backup.ts                      saves to data/backups/<backup-name>
  node scripts/pull-backup.ts --out my-copy.db     saves to a chosen path
  node scripts/pull-backup.ts --kind nightly       newest nightly copy (default: any)
  node scripts/pull-backup.ts --kind deploy        newest pre-update copy

The backup contains everyone's player codes, so keep it private and never commit it.
Exit code: 0 if downloaded and verified, 1 if not, 2 if the command was used wrongly.
`

/** Downloads a remote file as raw binary bytes over SSH directly into `destPath`. */
function streamFromVm(host: string, remotePath: string, destPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const fd = openSync(destPath, 'w', 0o600)
    const child = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', host, `sudo cat "${remotePath}"`], {
      stdio: ['ignore', fd, 'pipe'],
    })
    let errors = ''
    child.stderr!.setEncoding('utf8')
    child.stderr!.on('data', (chunk: string) => { errors += chunk })
    child.once('error', err => { closeSync(fd); reject(err) })
    child.once('close', code => {
      closeSync(fd)
      if (code === 0) resolve()
      else reject(new Problem(`Could not download backup from ${host}: ${errors.trim() || `exit code ${code}`}`))
    })
  })
}

/** Finds the latest backup on the VM, downloads it safely, and verifies SQLite integrity. */
async function main(): Promise<number> {
  const { values } = readOptions(HELP, {
    out: { type: 'string' },
    kind: { type: 'string', default: 'any' },
    host: { type: 'string', default: DEFAULT_HOST },
  })
  const kind = values.kind as string
  if (!['any', 'nightly', 'deploy'].includes(kind)) throw new UsageError('--kind must be any, nightly, or deploy.')
  const host = requireHost(values.host as string)
  const regex = kind === 'nightly' ? '^spades-2.*\\.db$' : kind === 'deploy' ? '^spades-deploy-.*\\.db$' : '^spades-.*\\.db$'
  const { code, output, errors } = runOnVm(host, `set -eu\nlatest=$(sudo ls -1t /var/lib/spades/backups 2>/dev/null | grep -E '${regex}' | head -1 || true)\nprintf '%s' "$latest"`)
  const name = output.trim()
  if (code !== 0 || !name) throw new Problem(`No matching backup found on ${host}: ${errors.trim() || 'folder is empty'}`)
  if (!isSafeBackupName(name)) throw new Problem(`Unexpected backup filename from ${host}: ${name}`)

  const target = (values.out as string | undefined) ?? join(ROOT, 'data', 'backups', name)
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
  const temp = `${target}.part-${process.pid}`
  try {
    await streamFromVm(host, `/var/lib/spades/backups/${name}`, temp)
    const check = verifyBackupFile(temp)
    renameSync(temp, target)
    console.log(`Saved ${basename(target)} (${check.bytes} bytes, schema v${check.userVersion}, integrity ok) -> ${target}`)
    return 0
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

if (import.meta.main) await runMain(main)
