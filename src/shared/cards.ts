/**
 * @file Cards, the deck and dealing.
 *
 * A card is two characters, its rank then its suit: 'AS' is the ace of spades and 'TH' the ten of
 * hearts. These names are used in messages, saved tables and the log, so they must not change.
 */

/** Suits in the order hands are displayed, not by strength. Spades are trumps, which `hand.ts` handles. */
const SUITS = ['H', 'S', 'D', 'C'] as const
/** Ranks from low to high. T is ten. */
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const

export type Suit = (typeof SUITS)[number]
/** A rank followed by a suit, such as 'QD'. */
export type Card = `${(typeof RANKS)[number]}${Suit}`

/** Returns a whole number from 0 up to, but not including, `maxExclusive`. */
export type RandomInt = (maxExclusive: number) => number

/** In display order: hearts, spades, diamonds, clubs, each low to high. */
export const FULL_DECK: readonly Card[] = SUITS.flatMap(s => RANKS.map(r => `${r}${s}` as const))

/** The suit of a card. */
export const suitOf = (card: Card): Suit => card[1] as Suit

/** 2 to 14, ace high. */
export const rankOf = (card: Card): number => (RANKS as readonly string[]).indexOf(card[0]!) + 2

/** Returns the cards in display order, without changing the original list. */
export const sortHand = (cards: readonly Card[]): Card[] =>
  [...cards].sort((a, b) => FULL_DECK.indexOf(a) - FULL_DECK.indexOf(b))

/** Shuffles a full deck (Fisher-Yates) and returns four sorted hands of 13. */
export function dealCards(random: RandomInt): Card[][] {
  const deck = [...FULL_DECK]
  for (let i = deck.length - 1; i > 0; i--) {
    const j = random(i + 1)
    const held = deck[i]!
    deck[i] = deck[j]!
    deck[j] = held
  }
  return [0, 13, 26, 39].map(start => sortHand(deck.slice(start, start + 13)))
}
