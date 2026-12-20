/**
 * @file The rules of a hand: bidding, blind nil, trading and playing.
 */

import { expect, test } from 'vitest'
import type { Card } from '../../src/shared/cards.ts'
import { applyToHand, legalCards, maxBid, nextSeat, partnerOf, startHand, stillChoosing, teamOf } from '../../src/shared/hand.ts'
import type { GameAction, HandState, Seat } from '../../src/shared/hand.ts'
import { DEFAULT_SETTINGS as D } from '../../src/shared/settings.ts'
import { deepFreeze, SUITED } from '../helpers.ts'

const NO_TRADE = { ...D, blindNilTrade: false }
const NONE = [false, false, false, false]
const ANY = [true, true, true, true]
/** A bid. */
const bid = (tricks: number): GameAction => ({ type: 'bid', tricks })
/** Playing a card. */
const play = (card: Card): GameAction => ({ type: 'play', card })
/** One seat's action. */
const act = (h: HandState, seat: number, a: GameAction, s = D) => applyToHand(h, seat as Seat, a, s)

/** Dealer is seat 3, so seat 0 bids and leads first. */
const bidding = (hands = SUITED) => startHand(hands, 3, NONE)
/** A hand in which everyone has bid 1. */
const playing = (hands: Card[][]) => [0, 1, 2, 3].reduce((h, s) => act(h, s, bid(1)), bidding(hands))
/** Plays these cards in order, each by whoever's turn it is. */
const playAll = (h: HandState, cards: Card[]) => cards.reduce((state, c) => act(state, state.turn, play(c)), h)

test('seats run clockwise with partners opposite', () =>
  expect([nextSeat(3), partnerOf(1), partnerOf(2), teamOf(2), teamOf(3)]).toEqual([0, 3, 0, 0, 1]))

test('players without the blind nil choice see their cards at once', () =>
  expect(bidding().looked).toEqual([true, true, true, true]))

test('players with the choice must make it before bidding', () => {
  const h = startHand(SUITED, 3, ANY)
  expect(h.looked).toEqual([false, false, false, false])
  expect(() => act(h, 0, bid(3))).toThrow('must-look-first')
})

test('anyone can look before their turn', () =>
  expect(act(startHand(SUITED, 3, ANY), 2, { type: 'look' }).looked).toEqual([false, false, true, false]))

test('looking rules out blind nil', () => {
  const h = act(startHand(SUITED, 3, ANY), 0, { type: 'look' })
  expect(() => act(h, 0, { type: 'blind' })).toThrow('blind-unavailable')
})

test('a committed blind nil cannot be undone by looking or repeating it', () => {
  const h = act(startHand(SUITED, 3, ANY), 1, { type: 'blind' })
  expect(() => act(h, 1, { type: 'look' })).toThrow('wrong-phase')
  expect(() => act(h, 1, { type: 'blind' })).toThrow('blind-unavailable')
})

test('an early blind nil stays hidden until its turn, then is announced and revealed', () => {
  let h = act(startHand(SUITED, 3, ANY), 1, { type: 'blind' })
  expect([h.bids[1], h.looked[1], h.turn]).toEqual([null, false, 0])
  h = act(act(h, 0, { type: 'look' }), 0, bid(4))
  expect([h.bids[1], h.looked[1], h.turn]).toEqual([{ tricks: 0, blind: true }, true, 2])
})

test('blind nil on your own turn is announced immediately', () => {
  const h = act(startHand(SUITED, 3, ANY), 0, { type: 'blind' })
  expect([h.bids[0], h.turn]).toEqual([{ tricks: 0, blind: true }, 1])
})

test('consecutive early blind nils are all announced', () => {
  const h = [1, 2, 3, 0].reduce((state, s) => act(state, s, { type: 'blind' }, NO_TRADE), startHand(SUITED, 3, ANY))
  expect([h.phase, h.turn, h.looked]).toEqual(['playing', 0, [true, true, true, true]])
})

test('bidding starts left of the dealer and goes round once', () => {
  let h = startHand(SUITED, 1, NONE)
  expect(h.turn).toBe(2)
  for (const s of [2, 3, 0, 1]) h = act(h, s, bid(2))
  expect([h.phase, h.turn, h.trick]).toEqual(['playing', 2, { leader: 2, plays: [] }])
})

test('bids out of turn are refused', () => expect(() => act(bidding(), 1, bid(2))).toThrow('not-your-turn'))

test.each([-1, 14, 2.5, NaN])('a bid of %s is refused', n =>
  expect(() => act(bidding(), 0, bid(n))).toThrow('bid-too-high'))

test('partners can bid at most 13 together unless the limit is off', () => {
  const h = act(act(bidding(), 0, bid(2)), 1, bid(3))
  expect(maxBid(h, 2, D)).toBe(11)
  expect(maxBid(h, 2, { ...D, teamBidCap: false })).toBe(13)
  expect(() => act(h, 2, bid(12))).toThrow('bid-too-high')
  expect(act(h, 2, bid(11)).bids[2]).toEqual({ tricks: 11, blind: false })
})

test('nil is still allowed when a partner has bid 13', () => {
  const h = act(act(bidding(), 0, bid(13)), 1, bid(0))
  expect(act(h, 2, bid(0)).bids[2]).toEqual({ tricks: 0, blind: false })
})

const MIXED: Card[][] = [
  ['2H', 'AS', '3D'],
  ['5H', '2S', '4D'],
  ['9H', 'KH', '5D'],
  ['3S', 'AC', '6D'],
]

test('the opening lead cannot be a spade unless only spades are held', () => {
  const h = playing(MIXED)
  expect(legalCards(h, 0)).toEqual(['2H', '3D'])
  expect(() => act(h, 0, play('AS'))).toThrow('illegal-card')
})

test('a hand of only spades may lead one while unbroken', () =>
  expect(legalCards(playing([['2S', 'AS'], ['2H', '3H'], ['4H', '5H'], ['6H', '7H']]), 0)).toEqual(['2S', 'AS']))

test('you must follow suit if you can, and may play anything if you cannot', () => {
  const h = playAll(playing(MIXED), ['2H'])
  expect(legalCards(h, 1)).toEqual(['5H'])
  expect(() => act(h, 1, play('2S'))).toThrow('illegal-card')
  expect(legalCards(playAll(h, ['5H', '9H']), 3)).toEqual(['3S', 'AC', '6D'])
})

test('only the player on turn has legal cards', () => {
  expect(legalCards(playing(MIXED), 1)).toEqual([])
  expect(legalCards(bidding(), 0)).toEqual([])
})

test('the highest card of the suit led wins when there are no spades', () => {
  const h = playAll(playing(MIXED), ['2H', '5H', '9H', 'AC'])
  expect(h.lastTrick?.winner).toBe(2)
})

test('a spade beats the suit led, and the winner leads next', () => {
  const h = playAll(playing(MIXED), ['2H', '5H', 'KH', '3S'])
  expect(h.lastTrick).toEqual({
    leader: 0, winner: 3,
    plays: [{ seat: 0, card: '2H' }, { seat: 1, card: '5H' }, { seat: 2, card: 'KH' }, { seat: 3, card: '3S' }],
  })
  expect([h.turn, h.trick, h.tricksTaken]).toEqual([3, { leader: 3, plays: [] }, [0, 0, 0, 1]])
})

test('the highest spade wins when several are played', () => {
  const h = playing([['2H', '3H'], ['9S', '3D'], ['TS', '4D'], ['4S', '5D']])
  expect(playAll(h, ['2H', '9S', 'TS', '4S']).lastTrick?.winner).toBe(2)
})

test('spades cannot be led until one is played on another suit', () => {
  const hands: Card[][] = [['2H', 'AS', '3D'], ['KH', '2S', '4D'], ['9H', '4S', '5D'], ['3H', '3S', '6D']]
  const unbroken = playAll(playing(hands), ['2H', 'KH', '9H', '3H'])
  expect([unbroken.spadesBroken, legalCards(unbroken, 1)]).toEqual([false, ['4D']])

  const voids: Card[][] = [['2H', 'AS', '3D'], ['KH', '2S', '4D'], ['9H', '4S', '5D'], ['7C', '3S', '6D']]
  const broken = playAll(playing(voids), ['2H', 'KH', '9H', '3S', '6D', '3D', '4D', '5D'])
  expect([broken.spadesBroken, broken.turn, legalCards(broken, 3)]).toEqual([true, 3, ['7C']])
  const other: Card[][] = [['2H', 'AS', '3D'], ['KH', '2S', '4D'], ['9H', '4S', '5D'], ['7C', '3S', '8S']]
  expect(legalCards(playAll(playing(other), ['2H', 'KH', '9H', '3S']), 3)).toEqual(['7C', '8S'])
})

test('a full hand ends after 13 tricks', () => {
  let h = playing(SUITED)
  while (h.phase === 'playing') h = act(h, h.turn, play(legalCards(h, h.turn)[0]!))
  expect([h.phase, h.tricksTaken, h.hands]).toEqual(['done', [0, 13, 0, 0], [[], [], [], []]])
})

test('rejects cards not held, plays out of turn and actions in the wrong phase', () => {
  const h = playing(MIXED)
  expect(() => act(h, 0, play('AH'))).toThrow('card-not-held')
  expect(() => act(h, 1, play('5H'))).toThrow('not-your-turn')
  expect(() => act(bidding(), 0, play('2H'))).toThrow('wrong-phase')
  expect(() => act(h, 0, bid(2))).toThrow('wrong-phase')
  expect(() => act(h, 0, { type: 'look' })).toThrow('wrong-phase')
})

test('never changes the state it is given', () => {
  const start = deepFreeze(startHand(SUITED, 3, ANY))
  let h = start
  for (const s of [0, 1, 2, 3]) h = deepFreeze(act(h, s, { type: 'blind' }))
  for (const s of [0, 1, 2, 3]) h = deepFreeze(act(h, s, trade(h.hands[s]![0]!)))
  for (let i = 0; i < 4; i++) h = deepFreeze(act(h, h.turn, play(legalCards(h, h.turn)[0]!)))
  expect(h.tricksTaken.reduce((a, b) => a + b)).toBe(1)
  expect(start.hands).toEqual(SUITED)
})

test('remembers every finished trick in order', () => {
  let h = playing(SUITED)
  const finished = []
  while (h.phase === 'playing') {
    h = act(h, h.turn, play(legalCards(h, h.turn)[0]!))
    if (h.trick.plays.length === 0) finished.push(h.lastTrick)
  }
  expect(finished).toHaveLength(13)
  expect(h.played).toEqual(finished)
})

// Trading a card after a blind nil

/** Trading a card. */
const trade = (card: Card): GameAction => ({ type: 'trade', card })
/** Seats 0 to 3 bid in turn: 'blind', or a number of tricks. */
const afterBids = (bids: ('blind' | number)[], s = D, hands = SUITED) => bids.reduce<HandState>((h, b, seat) =>
  b === 'blind' ? act(h, seat, { type: 'blind' }, s) : act(act(h, seat, { type: 'look' }, s), seat, bid(b), s), startHand(hands, 3, ANY))

test('partners swap one card after a blind nil, then the usual player leads', () => {
  let h = afterBids(['blind', 3, 4, 3])
  expect([h.phase, stillChoosing(h), h.turn]).toEqual(['trading', [0, 2], 0])
  h = act(act(h, 0, trade('AH')), 2, trade('2D'))
  expect([h.phase, stillChoosing(h), h.turn, legalCards(h, 0).length]).toEqual(['playing', [], 0, 13])
  expect(h.hands.map(cards => cards.length)).toEqual([13, 13, 13, 13])
  expect([h.hands[0]!.at(-1), h.hands[2]![0]]).toEqual(['2D', 'AH'])
  expect([h.hands[0]!.includes('AH'), h.hands[2]!.includes('2D')]).toEqual([false, false])
  expect(h.received).toEqual(['2D', null, 'AH', null])
})

test('nothing changes hands until both have chosen, in either order', () => {
  const before = afterBids([4, 3, 'blind', 3])
  const h = act(before, 2, trade('AD'))
  expect([h.phase, stillChoosing(h), h.hands]).toEqual(['trading', [0], SUITED])
  expect(act(h, 0, trade('2H')).hands[0]!.at(-1)).toBe('AD')
})

test('both partners blind trade the same way', () => {
  const h = act(act(afterBids(['blind', 3, 'blind', 3]), 2, trade('AD')), 0, trade('AH'))
  expect([h.phase, h.received]).toEqual(['playing', ['AD', null, 'AH', null]])
})

test('two teams trade independently, and play waits for both', () => {
  let h = afterBids(['blind', 'blind', 4, 4])
  expect(stillChoosing(h)).toEqual([0, 1, 2, 3])
  h = act(act(h, 1, trade('AS')), 3, trade('2C'))
  expect([h.phase, stillChoosing(h), h.hands[3]!.includes('AS')]).toEqual(['trading', [0, 2], true])
  expect(() => act(h, 1, trade('KS'))).toThrow('wrong-phase')
  h = act(act(h, 0, trade('AH')), 2, trade('2D'))
  expect([h.phase, h.received]).toEqual(['playing', ['2D', '2C', 'AH', 'AS']])
})

test.each([
  ['an ordinary nil', [0, 3, 4, 3], D],
  ['a blind nil with the setting off', ['blind', 3, 4, 3], NO_TRADE],
  ['a blind nil in a game saved before the setting existed', ['blind', 3, 4, 3], { ...D, blindNilTrade: undefined }],
] as const)('there is no trade after %s', (_, bids, settings) => {
  const h = afterBids([...bids], settings as typeof D)
  expect([h.phase, stillChoosing(h)]).toEqual(['playing', []])
})

test('a second choice, an outsider’s choice and a card not held are refused', () => {
  const h = act(afterBids(['blind', 3, 4, 3]), 0, trade('AH'))
  expect(() => act(h, 0, trade('KH'))).toThrow('wrong-phase')
  expect(() => act(h, 1, trade('AS'))).toThrow('wrong-phase')
  expect(() => act(h, 2, trade('AH'))).toThrow('card-not-held')
  expect(() => act(afterBids([1, 1, 1, 1]), 0, trade('AH'))).toThrow('wrong-phase')
})

test('nothing else can be done while trading', () => {
  const h = afterBids(['blind', 3, 4, 3])
  expect(legalCards(h, 0)).toEqual([])
  expect(() => act(h, 0, play('2H'))).toThrow('wrong-phase')
  expect(() => act(h, 0, bid(2))).toThrow('wrong-phase')
  expect(() => act(h, 0, { type: 'look' })).toThrow('wrong-phase')
  expect(() => act(h, 0, { type: 'blind' })).toThrow('wrong-phase')
})

test('a traded hand plays out to 13 tricks', () => {
  let h = act(act(afterBids(['blind', 13, 0, 0]), 0, trade('AH')), 2, trade('2D'))
  while (h.phase === 'playing') h = act(h, h.turn, play(legalCards(h, h.turn)[0]!))
  expect([h.phase, h.tricksTaken.reduce((a, b) => a + b)]).toEqual(['done', 13])
})
