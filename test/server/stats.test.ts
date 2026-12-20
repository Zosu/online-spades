/**
 * @file Adding results to statistics.
 */

import { PRESETS } from '../../src/shared/face.ts'
import { beforeEach, expect, test } from 'vitest'
import type { Db } from '../../src/server/db.ts'
import { openDb } from '../../src/server/db.ts'
import { createProfile } from '../../src/server/profiles.ts'
import { getStats, recordEvents } from '../../src/server/stats.ts'
import type { TableEvent } from '../../src/server/table.ts'
import { scoreHand } from '../../src/shared/scoring.ts'
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts'

let db: Db
let ids: Record<'ann' | 'bob' | 'cat' | 'dan' | 'eve', string>
beforeEach(() => {
  db = openDb(':memory:')
  const id = (name: string) => createProfile(db, name, PRESETS[0]).profile.id
  ids = { ann: id('Ann'), bob: id('Bob'), cat: id('Cat'), dan: id('Dan'), eve: id('Eve') }
})

/** Ann bids nil and makes it, Cat 4 (takes 6). Bob bids 3 and Dan a blind nil that fails. Eve then finishes for Dan. */
function hand(): TableEvent {
  const bids = [{ tricks: 0, blind: false }, { tricks: 3, blind: false }, { tricks: 4, blind: false }, { tricks: 0, blind: true }]
  const tricksTaken = [0, 5, 6, 2]
  return {
    t: 'handScored',
    summary: { handNumber: 1, bids, tricksTaken, teams: scoreHand(bids, tricksTaken, [0, 0], DEFAULT_SETTINGS), scoresAfter: [0, 0] },
    occupants: [ids.ann, ids.bob, ids.cat, ids.eve],
    bidders: [ids.ann, ids.bob, ids.cat, ids.dan],
  }
}
/** A finished game, with Eve in Dan's seat at the end. */
const finished = (winner: 0 | 1, scores: [number, number]): TableEvent =>
  ({ t: 'gameFinished', winner, scores, occupants: [ids.ann, ids.bob, ids.cat, ids.eve] })

test('a new player has empty statistics', () =>
  expect(getStats(db, ids.ann)).toEqual({
    games: 0, wins: 0, contracts: 0, contractsMade: 0, nils: 0, nilsMade: 0,
    blindNils: 0, blindNilsMade: 0, hands: 0, bags: 0, best: null, worst: null,
  }))

test('nil and blind nil belong to whoever bid them, not whoever finished the hand', () => {
  recordEvents(db, [hand()])
  expect(getStats(db, ids.ann)).toMatchObject({ nils: 1, nilsMade: 1, blindNils: 0, contracts: 0 })
  expect(getStats(db, ids.dan)).toMatchObject({ blindNils: 1, blindNilsMade: 0, nils: 0, hands: 0, bags: 0 })
  expect(getStats(db, ids.eve)).toMatchObject({ blindNils: 0 })
})

test('contracts belong to non-nil bidders', () => {
  recordEvents(db, [hand()])
  expect(getStats(db, ids.cat)).toMatchObject({ contracts: 1, contractsMade: 1 })
  expect(getStats(db, ids.bob)).toMatchObject({ contracts: 1, contractsMade: 1 })
  expect(getStats(db, ids.eve)).toMatchObject({ contracts: 0 })
})

test('hands and bags go to whoever finished the hand', () => {
  recordEvents(db, [hand(), hand()])
  expect(getStats(db, ids.ann)).toMatchObject({ hands: 2, bags: 4 })
  expect(getStats(db, ids.eve)).toMatchObject({ hands: 2, bags: 8 })
})

test('games count wins and the best and worst team scores', () => {
  recordEvents(db, [finished(0, [510, 200])])
  recordEvents(db, [finished(1, [-40, 560])])
  expect(getStats(db, ids.cat)).toMatchObject({ games: 2, wins: 1, best: 510, worst: -40 })
  expect(getStats(db, ids.eve)).toMatchObject({ games: 2, wins: 1, best: 560, worst: 200 })
  expect(getStats(db, ids.dan)).toMatchObject({ games: 0, best: null })
})
