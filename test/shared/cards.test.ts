/**
 * @file The deck, sorting and dealing.
 */

import { expect, test } from 'vitest'
import { dealCards, FULL_DECK, rankOf, sortHand, suitOf } from '../../src/shared/cards.ts'

test('deck has 52 distinct cards', () => expect(new Set(FULL_DECK).size).toBe(52))

test('reads rank and suit', () =>
  expect([rankOf('2H'), rankOf('TD'), rankOf('AS'), suitOf('TD')]).toEqual([2, 10, 14, 'D']))

test('sorts hearts, spades, diamonds, clubs, low to high', () =>
  expect(sortHand(['AC', '2D', 'KS', 'TH', '3H', '2S'])).toEqual(['3H', 'TH', '2S', 'KS', '2D', 'AC']))

test('deals four hands of 13 using every card', () => {
  const hands = dealCards(n => Math.floor(Math.random() * n))
  expect(hands.map(h => h.length)).toEqual([13, 13, 13, 13])
  expect(new Set(hands.flat()).size).toBe(52)
})

test('the deal depends on the random source', () =>
  expect(dealCards(() => 0)).not.toEqual(dealCards(n => n - 1)))
