/**
 * @file The SQLite database: its structure, upgrades, and saving tables.
 *
 * It holds profiles, signed-in devices, statistics and tables. Each table is saved whole, as JSON, after
 * every change, so that a restart loses nothing. Profiles are read and written in `profiles.ts`, and
 * statistics in `stats.ts`.
 */

import { DatabaseSync } from 'node:sqlite'
import type { Settings } from '../shared/settings.ts'
import { upgradeSettings } from '../shared/settings.ts'
import type { TableState } from './table.ts'

export type Db = DatabaseSync

/** Each entry upgrades the database by one version. Only ever add to the end. */
const MIGRATIONS = [
  `CREATE TABLE profiles (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar INTEGER NOT NULL, code TEXT NOT NULL UNIQUE
   ) STRICT;
   CREATE TABLE devices (
     token_hash TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id)
   ) STRICT;
   CREATE INDEX devices_by_profile ON devices(profile_id);
   CREATE TABLE stats (
     profile_id TEXT PRIMARY KEY REFERENCES profiles(id),
     games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
     contracts INTEGER NOT NULL DEFAULT 0, contractsMade INTEGER NOT NULL DEFAULT 0,
     nils INTEGER NOT NULL DEFAULT 0, nilsMade INTEGER NOT NULL DEFAULT 0,
     blindNils INTEGER NOT NULL DEFAULT 0, blindNilsMade INTEGER NOT NULL DEFAULT 0,
     hands INTEGER NOT NULL DEFAULT 0, bags INTEGER NOT NULL DEFAULT 0,
     best INTEGER, worst INTEGER
   ) STRICT;
   CREATE TABLE tables (
     code TEXT PRIMARY KEY, last_activity INTEGER NOT NULL, state TEXT NOT NULL
   ) STRICT;`,
  // Null means the numbered face in `avatar`, which also lets the previous version read this database.
  'ALTER TABLE profiles ADD COLUMN face TEXT',
]

/**
 * Opens the database, creating it if needed, and applies any upgrades it has not had yet.
 *
 * @param path A file, or ':memory:' for a temporary database in tests.
 */
export function openDb(path: string): Db {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000')
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let v = version; v < MIGRATIONS.length; v++) {
    transaction(db, () => db.exec(`${MIGRATIONS[v]}; PRAGMA user_version = ${v + 1}`))
  }
  return db
}

/** Runs `fn` so that either all of its changes are kept or, if it throws, none are. Can't be nested. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

/** Saves a table, replacing its earlier state. */
export function saveTable(db: Db, table: TableState): void {
  db.prepare(`INSERT INTO tables (code, last_activity, state) VALUES (?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET last_activity = excluded.last_activity, state = excluded.state`)
    .run(table.code, table.lastActivity, JSON.stringify(table))
}

/** Reads every saved table, bringing older settings up to date. */
export function loadTables(db: Db): TableState[] {
  return db.prepare('SELECT state FROM tables ORDER BY code').all().map(row => {
    const table = JSON.parse(row.state as string) as TableState
    const upgrade = (settings: Settings) => upgradeSettings(settings) as Settings
    return { ...table, settings: upgrade(table.settings), game: table.game && { ...table.game, settings: upgrade(table.game.settings) } }
  })
}

/** Deletes tables last used before a time, in milliseconds. Returns how many. */
export function deleteTablesBefore(db: Db, time: number): number {
  return Number(db.prepare('DELETE FROM tables WHERE last_activity < ?').run(time).changes)
}
