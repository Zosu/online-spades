/**
 * @file Helpers for tests of the shared rules: known hands, and playing them out.
 */

import type { Card } from '../src/shared/cards.ts'
import { FULL_DECK, suitOf } from '../src/shared/cards.ts'
import { applyToGame } from '../src/shared/game.ts'
import type { GameState } from '../src/shared/game.ts'
import { legalCards, SEATS } from '../src/shared/hand.ts'

/** Every card of one suit. */
const suit = (s: string): Card[] => FULL_DECK.filter(c => suitOf(c) === s)

/** Seat 0 holds all hearts, 1 all spades, 2 all diamonds, 3 all clubs. Seat 1 takes every trick. */
export const SUITED: Card[][] = [suit('H'), suit('S'), suit('D'), suit('C')]

/** Freezes a value and everything in it, so that a test fails if the rules change their input. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

/** Plays out a dealt SUITED hand: seat 1 bids 13 and makes it, everyone else makes nil. */
export function playSuited(game: GameState): GameState {
  let g = game
  for (const s of SEATS) if (!g.hand!.looked[s]) g = applyToGame(g, s, { type: 'look' })
  while (g.hand?.phase === 'bidding') {
    const { turn } = g.hand
    g = applyToGame(g, turn, { type: 'bid', tricks: turn === 1 ? 13 : 0 })
  }
  while (g.hand) g = applyToGame(g, g.hand.turn, { type: 'play', card: legalCards(g.hand, g.hand.turn)[0]! })
  return g
}
