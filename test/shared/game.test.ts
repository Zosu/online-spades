/**
 * @file Whole games: hands, bags, scores and winners.
 */

import { expect, test } from 'vitest'
import { applyToGame, cancelHand, dealHand, newGame } from '../../src/shared/game.ts'
import { DEFAULT_SETTINGS as D } from '../../src/shared/settings.ts'
import { playSuited, SUITED } from '../helpers.ts'

test('a new game waits for its first deal', () =>
  expect(newGame(D, 2)).toMatchObject({ scores: [0, 0], bags: [0, 0], handNumber: 0, nextDealer: 2, hand: null, winner: null }))

test('hands are scored until a team wins, and the higher score wins', () => {
  let g = newGame(D, 3)
  g = playSuited(dealHand(g, SUITED))
  expect([g.scores, g.winner, g.handNumber, g.nextDealer]).toEqual([[200, 230], null, 1, 0])
  g = playSuited(dealHand(playSuited(dealHand(g, SUITED)), SUITED))
  expect([g.scores, g.winner, g.hand, g.history.length]).toEqual([[600, 690], 1, null, 3])
  expect(() => dealHand(g, SUITED)).toThrow('wrong-phase')
})

test('the summary records the hand', () => {
  const [summary] = playSuited(dealHand(newGame(D, 3), SUITED)).history
  expect(summary).toMatchObject({ handNumber: 1, tricksTaken: [0, 13, 0, 0], scoresAfter: [200, 230] })
  expect(summary!.bids.map(b => b.tricks)).toEqual([0, 13, 0, 0])
})

test('bags carry over between hands', () => {
  const g = { ...newGame(D, 3), bags: [4, 7] as [number, number] }
  expect(playSuited(dealHand(g, SUITED)).bags).toEqual([4, 7])
})

test('cancelling a hand keeps the scores, hand number and dealer', () => {
  const g = playSuited(dealHand(newGame(D, 2), SUITED))
  expect(cancelHand(dealHand(g, SUITED))).toEqual({ ...g, finalTrick: null })
})

test('a hand cannot be dealt over another, or played before the deal', () => {
  const g = newGame(D, 3)
  expect(() => dealHand(dealHand(g, SUITED), SUITED)).toThrow('wrong-phase')
  expect(() => applyToGame(g, 0, { type: 'look' })).toThrow('wrong-phase')
  expect(() => cancelHand(g)).toThrow('wrong-phase')
})

test.each([100, 200] as const)('blind nil can need a deficit of %s at the deal', deficit => {
  const at = (scores: [number, number]) =>
    dealHand({ ...newGame({ ...D, blindNilDeficit: deficit }, 3), scores }, SUITED).hand!.blindEligible
  expect(at([0, deficit])).toEqual([true, false, true, false])
  expect(at([1, deficit])).toEqual([false, false, false, false])
})

test('blind nil can be open to all or nobody, and by default not in the first hand', () => {
  expect(dealHand(newGame({ ...D, blindNilDeficit: null }, 3), SUITED).hand!.blindEligible).toEqual([true, true, true, true])
  expect(dealHand(newGame(D, 3), SUITED).hand!.blindEligible).toEqual([false, false, false, false])
  expect(dealHand(newGame({ ...D, blindNil: false }, 3), SUITED).hand!.blindEligible).toEqual([false, false, false, false])
})

test('the thirteenth trick stays available until the next deal', () => {
  const g = playSuited(dealHand(newGame(D, 3), SUITED))
  expect(g.finalTrick).toMatchObject({ winner: 1, plays: { length: 4 } })
  expect(dealHand(g, SUITED).finalTrick).toBeNull()
})
