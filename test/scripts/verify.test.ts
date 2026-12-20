/**
 * @file Splitting simulated games, and deciding whether a verification covers a release.
 */

import { expect, test } from 'vitest'
import { covers, shards } from '../../scripts/lib/verification.ts'
import type { Verification } from '../../scripts/lib/verification.ts'

test('games are split so that every seed is played exactly once', () => {
  expect(shards(5000, 4)).toEqual([{ seed: 1, games: 1250 }, { seed: 1251, games: 1250 }, { seed: 2501, games: 1250 }, { seed: 3751, games: 1250 }])
  for (const [games, parts] of [[10, 3], [1, 8], [7, 7], [5000, 7]] as const) {
    const seeds = shards(games, parts).flatMap(s => Array.from({ length: s.games }, (_, i) => s.seed + i))
    expect(seeds).toEqual(Array.from({ length: games }, (_, i) => i + 1))
  }
})

const passed: Verification = { commit: 'abc', clean: true, full: true, passed: true, finishedAt: '2026-12-19T00:00:00.000Z', steps: [] }

test('a full pass covers the same code, and later changes to documents only', () => {
  expect(covers(passed, 'abc', [])).toBeNull()
  expect(covers(passed, 'def', ['docs/HANDOFF.md', 'README.md', 'docs/a.png'])).toBeNull()
})

test.each<[string, Verification | null, string, string[]]>([
  ['never been verified', null, 'abc', []],
  ['did not pass', { ...passed, passed: false }, 'abc', []],
  ['quick', { ...passed, full: false }, 'abc', []],
  ['uncommitted', { ...passed, clean: false }, 'abc', []],
  ['src/a.ts', passed, 'def', ['docs/HANDOFF.md', 'src/a.ts']],
])('says why the code is not covered: %s', (reason, verification, commit, changed) =>
  expect(covers(verification, commit, changed)).toContain(reason))
