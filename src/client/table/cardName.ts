/**
 * @file Cards in words, for screen readers and messages.
 */

import type { Card, Suit } from '../../shared/cards.ts'
import { rankOf, suitOf } from '../../shared/cards.ts'

/** Each suit in words. */
const SUIT_NAMES: Record<Suit, string> = { H: 'hearts', S: 'spades', D: 'diamonds', C: 'clubs' }
/** Ranks that have a name. The others are read as numbers. */
const RANK_NAMES: Record<number, string> = { 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' }

/** A card's full name, such as "Queen of spades". */
export const cardName = (card: Card): string =>
  `${RANK_NAMES[rankOf(card)] ?? rankOf(card)} of ${SUIT_NAMES[suitOf(card)]}`
