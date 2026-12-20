// Copies the database while the game is running, and deletes old copies.
// Usage: node deploy/backup.ts DATABASE FOLDER [--kind nightly|deploy] [--keep N]
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'

/** Backup series kept separately so frequent deploys never push out a week of nightly backups. */
export const BACKUP_KINDS = {
  nightly: { prefix: 'spades', keep: 7 },
  deploy: { prefix: 'spades-deploy', keep: 5 },
} as const
export type BackupKind = keyof typeof BACKUP_KINDS

/** Names this script gives copies in a series. Nothing else in the folder is ever deleted. */
const copyPattern = (prefix: string) => new RegExp(`^${prefix}-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}\\.db$`)

/** Makes a copy named after the time, keeps the newest `keep` in its series, and returns the new copy's path. */
export function backup(dbPath: string, dir: string, keep: number, now: Date, prefix = 'spades'): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const copy = join(dir, `${prefix}-${now.toISOString().slice(0, 19).replaceAll(':', '-')}.db`)
  rmSync(copy, { force: true })
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    db.prepare('VACUUM INTO ?').run(copy)
  } finally {
    db.close()
  }
  const match = copyPattern(prefix)
  const copies = readdirSync(dir).filter(name => match.test(name)).sort()
  for (const name of copies.slice(0, -keep)) rmSync(join(dir, name))
  return copy
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    options: {
      kind: { type: 'string', default: 'nightly' },
      keep: { type: 'string' },
    },
    allowPositionals: true,
    strict: true,
  })
  const [dbPath, dir] = positionals
  if (!dbPath || !dir || positionals.length !== 2) {
    throw new Error('Usage: node deploy/backup.ts DATABASE FOLDER [--kind nightly|deploy] [--keep N]')
  }
  const kind = values.kind as BackupKind
  if (!(kind in BACKUP_KINDS)) throw new Error(`Unknown --kind "${values.kind}". Use nightly or deploy.`)
  const settings = BACKUP_KINDS[kind]
  const keep = values.keep === undefined ? settings.keep : Number(values.keep)
  if (!Number.isInteger(keep) || keep < 1) throw new Error('--keep must be a whole number above 0.')
  console.log(`Backed up to ${backup(dbPath, dir, keep, new Date(), settings.prefix)}`)
}
