/**
 * @file Backing up the database while it is in use.
 */

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { backup } from '../../deploy/backup.ts'
import { loadTables, openDb, saveTable } from '../../src/server/db.ts'
import { newTable } from '../../src/server/table.ts'

test('backs up a database in use, and keeps only the newest 7 copies', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spades-backup-'))
  const copies = join(dir, 'backups')
  const live = openDb(join(dir, 'spades.db'))
  saveTable(live, newTable('ABCDE', 0))
  let latest = ''
  for (let day = 1; day <= 9; day++) latest = backup(join(dir, 'spades.db'), copies, 7, new Date(Date.UTC(2026, 11, day, 4)))
  writeFileSync(join(copies, 'notes.txt'), 'mine')
  backup(join(dir, 'spades.db'), copies, 7, new Date(Date.UTC(2026, 11, 9, 4)))

  const kept = readdirSync(copies).filter(f => f.endsWith('.db')).sort()
  expect(kept).toHaveLength(7)
  expect([kept[0], kept[6]]).toEqual(['spades-2026-12-03T04-00-00.db', 'spades-2026-12-09T04-00-00.db'])
  expect(readdirSync(copies)).toContain('notes.txt')
  const copy = openDb(latest)
  expect(loadTables(copy).map(t => t.code)).toEqual(['ABCDE'])
  copy.close()
  live.close()
  rmSync(dir, { recursive: true })
})
