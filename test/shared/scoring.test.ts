/**
 * @file Scoring, including the worked examples in the requirements.
 */

import { expect, test } from 'vitest'
import type { Bid } from '../../src/shared/hand.ts'
import { scoreHand, winnerOf } from '../../src/shared/scoring.ts'
import { DEFAULT_SETTINGS as D } from '../../src/shared/settings.ts'

/** An ordinary bid. */
const t = (tricks: number): Bid => ({ tricks, blind: false })
const n = t(0)
const b: Bid = { tricks: 0, blind: true }

// Seats 0 and 2 are the team being checked. The first seven rows are the examples in the requirements.
test.each<[Bid, Bid, number, number, number, number, number]>([
  // bids, tricks taken, bags before, points, bags after
  [t(4), t(3), 5, 4, 0, 72, 2],
  [t(4), t(3), 3, 3, 0, -70, 0],
  [n, t(4), 0, 5, 0, 141, 1],
  [n, t(4), 1, 4, 0, -59, 1],
  [n, t(4), 1, 3, 0, -139, 1],
  [b, t(4), 0, 4, 0, 240, 0],
  [t(4), t(3), 5, 4, 9, -28, 1],
  [b, t(4), 1, 4, 0, -159, 1],
  [n, n, 0, 0, 0, 200, 0],
  [n, n, 2, 0, 0, 2, 2],
])('%o and %o taking %i and %i with %i bags', (b0, b2, t0, t2, before, points, after) => {
  const [r] = scoreHand([b0, t(1), b2, t(1)], [t0, 13 - t0 - t2, t2, 0], [before, 0], D)
  expect([r.points, r.bagsCarried]).toEqual([points, after])
})

test('explains each part of a team result', () => {
  const [r] = scoreHand([n, t(1), t(4), t(1)], [1, 8, 4, 0], [9, 0], D)
  expect(r).toEqual({
    contract: 4, countedTricks: 4, contractMade: true, contractPoints: 40,
    nils: [{ seat: 0, blind: false, made: false, points: -100 }],
    bags: 1, penalty: 100, points: -159, bagsCarried: 0,
  })
})

test('a team of two nils has no contract to make', () =>
  expect(scoreHand([n, t(1), n, t(1)], [0, 13, 0, 0], [0, 0], D)[0].contractMade).toBeNull())

test('a failed nil can help the partner when the setting says so', () => {
  const s = { ...D, failedNilCounts: true }
  const [helped] = scoreHand([n, t(1), t(4), t(1)], [1, 9, 3, 0], [0, 0], s)
  expect([helped.points, helped.bags, helped.contractMade]).toEqual([-60, 0, true])
  const [short] = scoreHand([n, t(1), t(4), t(1)], [1, 10, 2, 0], [0, 0], s)
  expect([short.points, short.bags]).toEqual([-140, 0])
})

test('one hand can bring two penalties', () => {
  const [r] = scoreHand([t(1), t(1), t(1), t(1)], [6, 3, 4, 0], [3, 0], { ...D, bagLimit: 5 })
  expect([r.bags, r.penalty, r.bagsCarried]).toEqual([8, 200, 1])
})

test('bags still score with the penalty off', () => {
  const [r] = scoreHand([t(4), t(1), t(3), t(1)], [5, 4, 4, 0], [9, 0], { ...D, bagLimit: null })
  expect([r.points, r.penalty, r.bagsCarried]).toEqual([72, 0, 11])
})

test('uses the configured nil values and penalty', () => {
  const s = { ...D, nilValue: 50, blindNilValue: 300, bagPenalty: 30 }
  expect(scoreHand([n, t(1), b, t(1)], [0, 13, 0, 0], [0, 0], s)[0].points).toBe(350)
  expect(scoreHand([t(4), t(1), t(3), t(1)], [5, 4, 4, 0], [9, 0], s)[0].points).toBe(42)
})

test.each<[[number, number], number | null, 0 | 1 | null]>([
  [[500, 490], null, 0], [[510, 520], null, 1], [[500, 500], null, null], [[499, 300], null, null],
  [[-200, 100], -200, 1], [[-250, -210], -200, 1], [[-210, -210], -200, null], [[-200, 100], null, null],
])('with scores %o and floor %s the winner is %s', (scores, floor, winner) =>
  expect(winnerOf(scores, { ...D, floor })).toBe(winner))
