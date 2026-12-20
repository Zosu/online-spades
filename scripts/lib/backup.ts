/**
 * @file Verifying a downloaded SQLite backup before keeping it.
 */

import { statSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

/** What was verified about a backup file. */
export interface BackupCheck {
  bytes: number
  integrity: string
  userVersion: number
  tables: string[]
}

/** Opens a backup read-only and checks that it is non-empty, intact, and readable. */
export function verifyBackupFile(path: string): BackupCheck {
  const bytes = statSync(path).size
  if (bytes === 0) throw new Error('The downloaded backup file is empty.')
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const row = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string } | undefined
    const integrity = row?.integrity_check ?? 'no answer'
    if (integrity !== 'ok') throw new Error(`Backup integrity check failed: ${integrity}`)
    const version = db.prepare('PRAGMA user_version').get() as { user_version: number }
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(t => t.name)
    return { bytes, integrity, userVersion: version.user_version, tables }
  } finally {
    db.close()
  }
}

/** Ensures a remote backup filename is a plain .db basename before passing it to the VM shell. */
export function isSafeBackupName(name: string): boolean {
  return /^spades(?:-[a-z]+)?-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.db$/.test(name)
}
