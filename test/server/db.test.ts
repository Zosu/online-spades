/**
 * @file Saving tables, upgrading the database, and transactions.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { deleteTablesBefore, loadTables, openDb, saveTable, transaction } from '../../src/server/db.ts'
import { createProfile, getProfile } from '../../src/server/profiles.ts'
import { PRESETS } from '../../src/shared/face.ts'
import type { Settings } from '../../src/shared/settings.ts'
import { newTable } from '../../src/server/table.ts'
import { allBid, playing } from './driver.ts'

test('a table survives closing and reopening the file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spades-'))
  const table = allBid(playing())
  const db = openDb(join(dir, 'spades.db'))
  saveTable(db, newTable('ABCDE', 0))
  saveTable(db, table)
  db.close()
  const reopened = openDb(join(dir, 'spades.db'))
  expect(loadTables(reopened)).toEqual([table])
  reopened.close()
  rmSync(dir, { recursive: true })
})

test('a table saved with the older trailing setting keeps its rules, in the lobby and mid-hand', () => {
  const db = openDb(':memory:')
  const t = playing()
  const older = (on: boolean) => { const { blindNilDeficit: _, ...rest } = t.settings; return { ...rest, blindNilTrailingOnly: on } as unknown as Settings }
  saveTable(db, { ...t, settings: older(true), game: { ...t.game!, settings: older(false) } })
  const [loaded] = loadTables(db)
  expect([loaded!.settings.blindNilDeficit, loaded!.game!.settings.blindNilDeficit]).toEqual([100, null])
  expect(JSON.stringify(loaded)).not.toContain('blindNilTrailingOnly')
})

test('deletes only tables idle since before the given time', () => {
  const db = openDb(':memory:')
  saveTable(db, newTable('OLDAA', 99))
  saveTable(db, newTable('NEWAA', 100))
  expect(deleteTablesBefore(db, 100)).toBe(1)
  expect(loadTables(db).map(t => t.code)).toEqual(['NEWAA'])
})

test('a failed transaction changes nothing', () => {
  const db = openDb(':memory:')
  expect(() => transaction(db, () => { saveTable(db, newTable('ABCDE', 0)); throw new Error('full') })).toThrow('full')
  expect(loadTables(db)).toEqual([])
})

test('players from before custom faces keep the face they had', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spades-'))
  const file = join(dir, 'spades.db')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar INTEGER NOT NULL, code TEXT NOT NULL UNIQUE) STRICT;
    CREATE TABLE devices (token_hash TEXT PRIMARY KEY, profile_id TEXT NOT NULL) STRICT;
    INSERT INTO profiles VALUES ('a', 'Ann', 3, 'ABCD2345');
    PRAGMA user_version = 1`)
  old.close()
  const db = openDb(file)
  expect((db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check).toBe('ok')
  expect(getProfile(db, 'a')).toEqual({ id: 'a', name: 'Ann', face: PRESETS[3], code: 'ABCD2345' })
  const { profile } = createProfile(db, 'Bob', { kind: 'character', id: 'cat' })
  expect(getProfile(db, profile.id)?.face).toEqual({ kind: 'character', id: 'cat' })
  db.close()
  rmSync(dir, { recursive: true })
})
