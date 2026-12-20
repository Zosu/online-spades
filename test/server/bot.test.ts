/**
 * @file How bots bid, trade and play in chosen positions.
 */

import { expect, test } from 'vitest'
import type { Card } from '../../src/shared/cards.ts'
import { dealCards } from '../../src/shared/cards.ts'
import type { FinishedTrick, Seat } from '../../src/shared/hand.ts'
import { decide } from '../../src/server/bot.ts'
import { seeded } from './playthrough.ts'
import { position } from './botHelpers.ts'

const STRONG: Card[] = ['AH', 'KH', '2H', 'AS', 'KS', 'QS', 'JS', '3D', '4D', 'AD', '2C', '3C', '4C']
const SAFE_NIL: Card[] = ['2H', '3H', '5H', '7H', '2S', '4S', '2D', '3D', '6D', '8D', '2C', '4C', '9C']
const OPEN = [null, null, null, null]

/** What a bot bids in this position. */
function bid(p: Parameters<typeof position>[0]): number {
  const action = decide(position({ bids: OPEN, ...p }))
  if (action.type !== 'bid') throw new Error(`Expected a bid, got ${action.type}`)
  return action.tricks
}
/** What a bot plays in this position. */
function play(p: Parameters<typeof position>[0]): Card {
  const action = decide(position(p))
  if (action.type !== 'play') throw new Error(`Expected a card, got ${action.type}`)
  return action.card
}

test.each(['easy', 'medium'] as const)('%s bids a strong hand high', level => {
  expect(bid({ level, hand: STRONG })).toBeGreaterThanOrEqual(5)
  expect(bid({ level, hand: STRONG })).toBeLessThanOrEqual(8)
})

test('medium bids nil on a safe hand, easy bids 1', () => {
  expect(bid({ hand: SAFE_NIL })).toBe(0)
  expect(bid({ hand: SAFE_NIL, level: 'easy' })).toBe(1)
})

test('medium does not bid nil when nil is worth nothing', () =>
  expect(bid({ hand: SAFE_NIL, settings: { nilValue: 0 } })).toBeGreaterThanOrEqual(1))

test.each(['easy', 'medium'] as const)('%s never bids above the limit', level => {
  expect(bid({ level, hand: STRONG, bids: [null, 0, 13, 0] })).toBe(0)
  expect(bid({ level, hand: STRONG, bids: [null, 0, 11, 0] })).toBeLessThanOrEqual(2)
})

test('bids more carefully beside a partner nil', () => {
  const hand: Card[] = ['KH', '4H', '3H', 'QD', '5D', '2D', 'KC', '6C', '3C', 'AS', '7S', '4S', '2S']
  const beside = bid({ hand, bids: [null, 3, 0, 3] })
  expect(beside).toBeGreaterThanOrEqual(1)
  expect(beside).toBeLessThan(bid({ hand, bids: [null, 3, 3, 3] }))
})

test('does not bid nil beside a partner nil', () =>
  expect(bid({ hand: SAFE_NIL, bids: [null, 5, 0, 5] })).toBeGreaterThanOrEqual(1))

test('wins as cheaply as possible', () =>
  expect(play({ hand: ['2H', 'TH', 'AH'], trick: ['5H', '7H', '9H'] })).toBe('TH'))

test('does not overtake a winning partner when last to play', () =>
  expect(play({ hand: ['2H', 'AH'], trick: ['5H', 'KH', '7H'] })).toBe('2H'))

test('covers a partner nil that is winning', () =>
  expect(play({ hand: ['2H', 'AH'], bids: [3, 3, 0, 3], trick: ['5H', 'QH', '7H'] })).toBe('AH'))

test('covers a partner nil even when its own contract is made', () =>
  expect(play({ hand: ['2H', 'AH'], bids: [3, 3, 0, 3], tricks: [3, 0, 0, 0], trick: ['5H', 'QH', '7H'] })).toBe('AH'))

test('plays high before a partner nil has played', () =>
  expect(play({ hand: ['2H', 'AH'], bids: [3, 3, 0, 3], trick: ['5H'] })).toBe('AH'))

test('leads high to cover a partner nil', () =>
  expect(play({ hand: ['2H', 'AH', '3D'], bids: [3, 3, 0, 3], tricks: [3, 0, 0, 0] })).toBe('AH'))

test('stops covering once the partner nil is broken', () =>
  expect(play({ hand: ['2H', 'AH'], bids: [3, 3, 0, 3], tricks: [3, 0, 1, 0], trick: ['5H', 'QH', '7H'] })).toBe('2H'))

test('ducks under an opponent nil that is winning', () =>
  expect(play({ hand: ['8H', 'KH'], bids: [3, 4, 3, 0], trick: ['3H', '5H', '9H'] })).toBe('8H'))

test('keeps its own nil', () =>
  expect(play({ hand: ['3H', '9H', 'KH'], bids: [0, 3, 3, 3], trick: ['TH'] })).toBe('9H'))

test('avoids bags once the contract is made', () =>
  expect(play({ hand: ['3H', 'JH', 'AH'], tricks: [4, 0, 2, 0], trick: ['TH', 'QH', '2H'] })).toBe('JH'))

test('takes extra tricks when bags cost nothing', () =>
  expect(play({ hand: ['3H', 'AH'], tricks: [4, 0, 2, 0], trick: ['TH', '2H', 'QH'], settings: { bagLimit: null } })).toBe('AH'))

test('easy ignores a partner nil', () =>
  expect(play({ level: 'easy', hand: ['2H', 'AH'], bids: [3, 3, 0, 3], tricks: [3, 0, 0, 0], trick: ['5H', 'QH', '7H'] })).toBe('2H'))

/** A finished trick. */
const trick = (leader: Seat, cards: Card[], winner: Seat): FinishedTrick =>
  ({ leader, winner, plays: cards.map((card, i) => ({ seat: ((leader + i) % 4) as Seat, card })) })

test('hard leads a king once the ace has gone; medium does not know', () => {
  const p = { hand: ['3H', 'KH', '4D', '5D'] as Card[], tricks: [0, 1, 0, 0], played: [trick(1, ['AH', '5H', '6H', '7H'], 1)] }
  expect(play({ ...p, level: 'hard' })).toBe('KH')
  expect(play(p)).not.toBe('KH')
})

test('hard does not lead a suit an opponent has run out of', () => {
  const p = { hand: ['3H', 'AH', '4C', '6C'] as Card[], tricks: [1, 0, 0, 0], played: [trick(0, ['9H', '2D', '5H', '6H'], 0)] }
  expect(play({ ...p, level: 'hard' })).toMatch(/C$/)
  expect(play(p)).toBe('AH')
})

test('hard leads that suit again once every spade is accounted for', () => {
  const spades = ['2S', '3S', '4S', '5S', '6S', '7S', '8S', '9S', 'TS', 'JS', 'QS', 'KS', 'AS'] as Card[]
  const played = [
    trick(0, ['9H', '2D', '5H', '6H'], 0), trick(0, spades.slice(0, 4), 3), trick(3, spades.slice(4, 8), 2),
    trick(2, spades.slice(8, 12), 1), trick(1, ['AS', '2C', '3C', '5C'], 1),
  ]
  expect(play({ level: 'hard', hand: ['3H', 'AH', '4C', '6C'], tricks: [1, 2, 1, 1], played })).toBe('AH')
})

test('hard bids only what wins the game', () => {
  const p = { hand: STRONG, bids: [null, 3, 3, 4], scores: [460, 100] as [number, number] }
  expect(bid({ ...p, level: 'hard' })).toBe(1)
  expect(bid({ ...p, level: 'hard', scores: [460, 450] })).toBeGreaterThan(1)
  expect(bid(p)).toBeGreaterThan(1)
})

test('hard weighs nil by what it is worth', () => {
  const hand: Card[] = ['2H', '3H', 'KH', '2S', '4S', '7S', '2D', '3D', '6D', '2C', '3C', '5C', '8C']
  expect(bid({ level: 'hard', hand, settings: { nilValue: 10 } })).toBeGreaterThan(0)
  expect(bid({ level: 'hard', hand })).toBe(0)
})

test('hard joins a hand with no record of earlier tricks', () => {
  const input = position({ level: 'hard', hand: ['3H', 'KH', '4D'], tricks: [2, 3, 3, 2] })
  const { played: _, ...rest } = input
  const action = decide({ ...rest, played: [] })
  expect(action.type === 'play' && input.view.hand!.legal.includes(action.card)).toBe(true)
})

test('hard takes an extra trick to stop the opponents making their contract', () => {
  const p = { hand: ['2H', '5H', 'AH'] as Card[], tricks: [4, 2, 2, 2], trick: ['TH', '3H', 'QH'] as Card[] }
  expect(play({ ...p, level: 'hard' })).toBe('AH')
  expect(play(p)).toBe('5H')
  // With lower bids they have already made it, so there is nothing to stop.
  expect(play({ ...p, level: 'hard', bids: [3, 2, 3, 2] })).toBe('5H')
})

test('hard takes more risk with nil when far behind', () => {
  const nils = (scores: [number, number]) => Array.from({ length: 300 }, (_, i) => dealCards(seeded(i + 1))[0]!)
    .filter(hand => bid({ level: 'hard', hand, scores }) === 0).length
  expect(nils([0, 200])).toBeGreaterThan(nils([0, 0]))
})

test('a hard bot far behind does not bid a nil that is worth little or nothing', () => {
  const nils = (nilValue: number) => Array.from({ length: 300 }, (_, i) => dealCards(seeded(i + 1))[0]!)
    .filter(hand => bid({ level: 'hard', hand, scores: [0, 200], settings: { nilValue } }) === 0).length
  expect(nils(0)).toBe(0)
  expect(nils(10)).toBeLessThan(nils(100))
})

test.each(['medium', 'hard'] as const)('%s counts a failed nil towards the contract only when the setting says so', level => {
  const p = {
    level, hand: ['3H', 'AH', '4C', '5C', '6C'] as Card[], bids: [4, 3, 0, 3], tricks: [2, 2, 2, 2], trick: ['9H', '2H', 'TH'] as Card[],
  }
  expect(play({ ...p, settings: { failedNilCounts: true } })).toBe('3H')
  expect(play(p)).toBe('AH')
})

// Trading

/** The card a bot gives away from this hand. */
function tradeFrom(hand: Card[], blind: 'me' | 'partner'): Card {
  const input = position({ hand, bids: blind === 'me' ? [0, 3, 4, 3] : [4, 3, 0, 3] })
  const me = blind === 'me' ? 0 : 2
  input.view.seats[me]!.bid = { tricks: 0, blind: true }
  Object.assign(input.view.hand!, { phase: 'trading', choosing: [0, 2] })
  const action = decide(input)
  if (action.type !== 'trade') throw new Error(`Expected a trade, got ${action.type}`)
  return action.card
}

test('a bot holding the blind nil gives up its most dangerous card', () => {
  expect(tradeFrom(['2H', '3H', '5H', '7H', 'AS', '4S', '2D', '3D', '6D', '8D', '2C', '4C', '9C'], 'me')).toBe('AS')
  expect(tradeFrom(['2H', '3H', '5H', '7H', 'KS', '4S', '2D', '3D', '6D', '8D', '2C', '4C', 'AC'], 'me')).toBe('KS')
})

test('a bot gives a partner’s blind nil its lowest side card, from the shortest suit', () => {
  expect(tradeFrom(STRONG, 'partner')).toBe('2H')
  expect(tradeFrom(['2H', '3H', '5H', '7H', 'AS', '2S', '2D', '3D', '6D', '8D', 'KD', '2C', '9C'], 'partner')).toBe('2C')
  expect(tradeFrom(['2S', '3S', '5S', '7S', 'AS', '4S', '6S', '8S', '9S', 'TS', 'JS', 'QS', 'KS'], 'partner')).toBe('2S')
})
