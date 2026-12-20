/**
 * @file The saved result of `npm run verify`, and deciding whether it covers the code being released.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** One check that was run, and how it went. */
export interface Step { name: string; passed: boolean; seconds: number; detail: string }

/** What `npm run verify` found. `npm run release` relies on it. */
export interface Verification {
  commit: string
  /** Whether the code that was tested was exactly that commit. */
  clean: boolean
  full: boolean
  passed: boolean
  finishedAt: string
  steps: Step[]
}

/** The result's file name inside `.verify`. */
const FILE = 'result.json'

/** Saves a result, replacing the one before. */
export function saveVerification(folder: string, verification: Verification): void {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, FILE), `${JSON.stringify(verification, null, 2)}\n`)
}

/** Reads the last result, or null if there is none. */
export function loadVerification(folder: string): Verification | null {
  try {
    return JSON.parse(readFileSync(join(folder, FILE), 'utf8')) as Verification
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** Whether a file only documents the project, so that changing it can't change how the game behaves. */
export const isDocument = (path: string) => path.startsWith('docs/') || path.endsWith('.md')

/** Null if a full pass covers this commit. Otherwise why not. `changed` lists the files that differ from the verified commit. */
export function covers(verification: Verification | null, commit: string, changed: readonly string[]): string | null {
  if (!verification) return 'this code has never been verified'
  if (!verification.passed) return 'the last verification did not pass'
  if (!verification.full) return 'the last verification was a quick one'
  if (!verification.clean) return 'the last verification included uncommitted changes'
  if (verification.commit === commit) return null
  const code = changed.filter(path => !isDocument(path))
  return code.length === 0 ? null : `code has changed since the last verification: ${code.slice(0, 5).join(', ')}${code.length > 5 ? ' and more' : ''}`
}

/** Splits games between processes. A game depends only on its seed, so together they play exactly the same ones. */
export function shards(games: number, processes: number): { seed: number; games: number }[] {
  const size = Math.ceil(games / processes)
  return Array.from({ length: Math.ceil(games / size) }, (_, i) => ({ seed: i * size + 1, games: Math.min(size, games - i * size) }))
}
