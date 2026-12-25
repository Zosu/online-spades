/**
 * @file Where seats appear on the screen, and when a finished trick is held.
 */

import { expect, test } from 'vitest'
import { cardName } from '../../src/client/table/cardName.ts'
import { placeOf, viewpointOf } from '../../src/client/table/layout.ts'
import { heldTrick } from '../../src/client/table/trickHold.ts'
import type { Seat } from '../../src/shared/hand.ts'
import { actAs, allBid, dealNext, finishHand, playing, run } from '../server/driver.ts'
import { seenBy } from './fixtures.ts'

test('next clockwise sits on the left, partner at the top', () => {
  expect([0, 1, 2, 3].map(s => placeOf(s as Seat, 0))).toEqual(['bottom', 'left', 'top', 'right'])
  expect([0, 1, 2, 3].map(s => placeOf(s as Seat, 2))).toEqual(['top', 'right', 'bottom', 'left'])
})

test('players sit at the bottom, and watchers sit with whoever they watch', () => {
  const t = run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 })
  expect(['cat', 'eve', 'fay'].map(p => viewpointOf(seenBy(p, t)))).toEqual([2, 1, 0])
})

test('a finished trick is held, but not on first sight or when nothing new finished', () => {
  let t = allBid(playing())
  for (const card of ['2H', '2S', '2D'] as const) t = actAs(t, ['ann', 'bob', 'cat'][['2H', '2S', '2D'].indexOf(card)]!, { type: 'play', card })
  const before = seenBy('ann', t)
  const after = seenBy('ann', actAs(t, 'dan', { type: 'play', card: '2C' }))
  expect(heldTrick(before, after)).toMatchObject({ winner: 1, plays: { length: 4 } })
  expect(heldTrick(null, after)).toBeNull()
  expect(heldTrick(after, after)).toBeNull()
})

test('the thirteenth trick is held after the hand is scored, but a new deal holds nothing', () => {
  const t = finishHand(playing()).table
  const over = seenBy('ann', t)
  expect(heldTrick({ ...over, lastTrick: null }, over)).toMatchObject({ winner: 1 })
  expect(heldTrick(over, seenBy('ann', dealNext(t)))).toBeNull()
})

test('cards are named in words', () =>
  expect([cardName('QS'), cardName('TD'), cardName('AH'), cardName('2C')])
    .toEqual(['Queen of spades', '10 of diamonds', 'Ace of hearts', '2 of clubs']))
