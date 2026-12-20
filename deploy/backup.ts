// Copies the database while the game is running, and deletes old copies.
// Usage: node deploy/backup.ts DATABASE FOLDER
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** Names this script gives its copies. Nothing else in the folder is ever deleted. */
const COPY_NAME = /^spades-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.db$/

/** Makes a copy named after the time, keeps the newest `keep`, and returns the new copy's path. */
export function backup(dbPath: string, dir: string, keep: number, now: Date): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const copy = join(dir, `spades-${now.toISOString().slice(0, 19).replaceAll(':', '-')}.db`)
  rmSync(copy, { force: true })
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    db.prepare('VACUUM INTO ?').run(copy)
  } finally {
    db.close()
  }
  const copies = readdirSync(dir).filter(name => COPY_NAME.test(name)).sort()
  for (const name of copies.slice(0, -keep)) rmSync(join(dir, name))
  return copy
}

if (import.meta.main) {
  const [dbPath, dir] = process.argv.slice(2)
  if (!dbPath || !dir) throw new Error('Usage: node deploy/backup.ts DATABASE FOLDER')
  console.log(`Backed up to ${backup(dbPath, dir, 7, new Date())}`)
}
