/**
 * @file Verifying downloaded SQLite backups and filename validation (`scripts/lib/backup.ts`).
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { isSafeBackupName, verifyBackupFile } from '../../scripts/lib/backup.ts'
import { openDb, saveTable } from '../../src/server/db.ts'
import { newTable } from '../../src/server/table.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

test('accepts only expected backup basenames', () => {
  expect(isSafeBackupName('spades-2026-12-19T04-00-00.db')).toBe(true)
  expect(isSafeBackupName('spades-deploy-2026-12-19T04-05-06.db')).toBe(true)
  expect(isSafeBackupName('../spades-2026-12-19T04-00-00.db')).toBe(false)
  expect(isSafeBackupName('spades.db; rm -rf /')).toBe(false)
})

test('verifies a valid backup and rejects empty or corrupted files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spades-pull-backup-'))
  dirs.push(dir)
  const good = join(dir, 'spades-2026-12-19T04-00-00.db')
  const db = openDb(good)
  saveTable(db, newTable('ABCDE', 0))
  db.close()

  const result = verifyBackupFile(good)
  expect(result.bytes).toBeGreaterThan(0)
  expect(result.integrity).toBe('ok')
  expect(result.userVersion).toBeGreaterThanOrEqual(2)
  expect(result.tables).toContain('tables')

  const empty = join(dir, 'empty.db')
  writeFileSync(empty, '')
  expect(() => verifyBackupFile(empty)).toThrow('empty')

  const corrupt = join(dir, 'corrupt.db')
  writeFileSync(corrupt, 'not a sqlite database')
  expect(() => verifyBackupFile(corrupt)).toThrow()
})
