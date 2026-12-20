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

test('nightly and deploy backups keep separate retention pools', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spades-backup-kinds-'))
  const copies = join(dir, 'backups')
  const live = openDb(join(dir, 'spades.db'))
  saveTable(live, newTable('ABCDE', 0))
  for (let day = 1; day <= 7; day++) backup(join(dir, 'spades.db'), copies, 7, new Date(Date.UTC(2026, 11, day, 4)), 'spades')
  for (let n = 1; n <= 8; n++) backup(join(dir, 'spades.db'), copies, 5, new Date(Date.UTC(2026, 11, 7, 10, n)), 'spades-deploy')
  const all = readdirSync(copies).sort()
  expect(all.filter(f => f.startsWith('spades-2026-'))).toHaveLength(7)
  const deploys = all.filter(f => f.startsWith('spades-deploy-'))
  expect(deploys).toHaveLength(5)
  expect(deploys[0]).toBe('spades-deploy-2026-12-07T10-04-00.db')
  live.close()
  rmSync(dir, { recursive: true })
})
